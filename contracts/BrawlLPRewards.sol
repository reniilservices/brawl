// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IERC20L {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

interface IRouterL {
    function addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline)
        external payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity);
    function removeLiquidityETHSupportingFeeOnTransferTokens(address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline)
        external returns (uint256 amountETH);
}

/// @title Brawl liquidity locker and farm for the $BRAWL/PLS PulseX pool. No owner.
/// @notice Add PLS + $BRAWL (or LP you already have) and lock it for 30, 90 or 180 days. Each lock is a
/// position with a weight of its LP x1, x2 or x3. Two kinds of reward:
///  - $BRAWL the treasury adds with addRewards(amount, days). It streams out every second by weight.
///    Nothing is minted; when the pot runs dry rewards pause until the next top-up.
///  - Early-exit penalties. Leaving before the lock ends costs 20% of the position's LP, shrinking in a
///    straight line to 0% at the unlock time. That LP is shared at once, by weight, among everyone still
///    in a timed lock, and can be claimed as LP.
/// After its unlock time a position can be withdrawn with no penalty, or locked again. An unlocked
/// position counts x1 once anyone calls poke.
/// lockForever stakes LP that can NEVER be withdrawn by anyone (the launch liquidity). It earns the
/// $BRAWL rewards at x1 for its beneficiary, but takes no share of penalties.
contract BrawlLPRewards {
    IERC20L public immutable lp;
    IERC20L public immutable reward;      // $BRAWL
    IRouterL public immutable router;
    address public immutable treasury;

    uint256 public constant MAX_PENALTY_BPS = 2000;   // 20%
    uint256 private constant FOREVER = type(uint64).max;

    struct Position {
        address owner;
        bool forever;
        uint64 start;
        uint64 unlockAt;
        uint32 lockDays;
        uint256 amount;       // LP
        uint256 weight;       // amount x multiplier
        uint256 rPaid;        // reward per weight already counted
        uint256 pPaid;        // penalty LP per weight already counted
        uint256 rOwed;        // $BRAWL to claim
        uint256 pOwed;        // LP to claim
    }
    Position[] internal pos;                  // id 0 unused
    mapping(address => uint256[]) internal ids;

    uint256 public totalStaked;      // LP in positions
    uint256 public totalLocked;      // of that, locked forever
    uint256 public totalWeight;      // all positions
    uint256 public timedWeight;      // timed positions only (they share penalties)

    // $BRAWL stream
    uint256 public rate;
    uint256 public finish;
    uint256 public lastUpdate;
    uint256 public perWeight;        // scaled 1e18
    uint256 public unassigned;       // stream time with nobody staking
    uint256 public reserved;         // $BRAWL owed or still to stream

    // penalty LP
    uint256 public penPerWeight;     // scaled 1e36 (LP amounts are large; extra precision keeps dust tiny)
    uint256 public bonusReserved;    // penalty LP owed to lockers
    uint256 public orphanLp;         // penalty LP with nobody to share it: stays in the contract for good
    uint256 public totalPenalties;

    uint256 private lock_ = 1;

    event Locked(uint256 indexed id, address indexed owner, uint256 amount, uint256 days_, bool forever);
    event Relocked(uint256 indexed id, uint256 days_);
    event Withdrawn(uint256 indexed id, address indexed owner, uint256 amount, uint256 penalty);
    event Claimed(uint256 indexed id, address indexed owner, uint256 rewardOut, uint256 lpOut);
    event RewardsAdded(uint256 amount, uint256 rate, uint256 finish);
    event Reclaimed(uint256 amount);

    error Zero(); error BadDays(); error NotOwner(); error Forever(); error NotTreasury(); error Shorter(); error Reentry(); error NotRouter(); error Refund();

    modifier nonReentrant() { if (lock_ != 1) revert Reentry(); lock_ = 2; _; lock_ = 1; }

    constructor(address lp_, address reward_, address treasury_, address router_) {
        if (lp_ == address(0) || reward_ == address(0) || treasury_ == address(0) || router_ == address(0)) revert Zero();
        lp = IERC20L(lp_); reward = IERC20L(reward_); treasury = treasury_; router = IRouterL(router_);
        pos.push();
        IERC20L(reward_).approve(router_, type(uint256).max);
        IERC20L(lp_).approve(router_, type(uint256).max);
    }

    receive() external payable { if (msg.sender != address(router)) revert NotRouter(); }

    // ---------- views ----------
    function multiplier(uint256 days_) public pure returns (uint256) {
        if (days_ == 30) return 1; if (days_ == 90) return 2; if (days_ == 180) return 3;
        revert BadDays();
    }
    function positionsOf(address who) external view returns (uint256[] memory) { return ids[who]; }
    function positionCount() external view returns (uint256) { return pos.length - 1; }
    function getPosition(uint256 id) external view returns (Position memory) { return pos[id]; }
    function _now() internal view returns (uint256) { return block.timestamp < finish ? block.timestamp : finish; }
    function perWeightNow() public view returns (uint256) {
        if (totalWeight == 0 || lastUpdate >= _now()) return perWeight;
        return perWeight + (_now() - lastUpdate) * rate * 1e18 / totalWeight;
    }
    /// @notice $BRAWL a position can claim now.
    function earned(uint256 id) public view returns (uint256) {
        Position storage p = pos[id];
        return p.rOwed + p.weight * (perWeightNow() - p.rPaid) / 1e18;
    }
    /// @notice Penalty LP a position can claim now.
    function bonus(uint256 id) public view returns (uint256) {
        Position storage p = pos[id];
        if (p.forever) return p.pOwed;
        return p.pOwed + p.weight * (penPerWeight - p.pPaid) / 1e36;
    }
    /// @notice LP the position would lose if withdrawn now.
    function penaltyOf(uint256 id) public view returns (uint256) {
        Position storage p = pos[id];
        if (p.forever || block.timestamp >= p.unlockAt || p.amount == 0) return 0;
        return p.amount * MAX_PENALTY_BPS * (p.unlockAt - block.timestamp) / (uint256(p.unlockAt - p.start) * 10000);
    }

    // ---------- accounting ----------
    function _update() internal {
        uint256 t = _now();
        if (t > lastUpdate) {
            if (totalWeight == 0) unassigned += (t - lastUpdate) * rate;
            else perWeight += (t - lastUpdate) * rate * 1e18 / totalWeight;
            lastUpdate = t;
        }
    }
    function _settle(Position storage p) internal {
        p.rOwed += p.weight * (perWeight - p.rPaid) / 1e18; p.rPaid = perWeight;
        if (!p.forever) { p.pOwed += p.weight * (penPerWeight - p.pPaid) / 1e36; p.pPaid = penPerWeight; }
    }
    function _setWeight(Position storage p, uint256 w) internal {
        totalWeight = totalWeight - p.weight + w;
        if (!p.forever) timedWeight = timedWeight - p.weight + w;
        p.weight = w;
    }
    function _create(address owner, uint256 amount, uint256 days_, bool forever) internal returns (uint256 id) {
        if (amount == 0) revert Zero();
        uint256 m = forever ? 1 : multiplier(days_);
        id = pos.length;
        Position storage p = pos.push();
        p.owner = owner; p.forever = forever; p.start = uint64(block.timestamp);
        p.unlockAt = forever ? uint64(FOREVER) : uint64(block.timestamp + days_ * 1 days); p.lockDays = uint32(days_);
        p.amount = amount; p.rPaid = perWeight; p.pPaid = penPerWeight;
        _setWeight(p, amount * m);
        totalStaked += amount; if (forever) totalLocked += amount;
        ids[owner].push(id);
        emit Locked(id, owner, amount, days_, forever);
    }
    function _pullLp(uint256 amount) internal returns (uint256 got) {
        uint256 b = lp.balanceOf(address(this));
        lp.transferFrom(msg.sender, address(this), amount);
        got = lp.balanceOf(address(this)) - b;
    }
    function _own(uint256 id) internal view returns (Position storage p) {
        p = pos[id];
        if (p.owner != msg.sender || id == 0) revert NotOwner();
    }

    // ---------- lockers ----------
    /// @notice Adds PLS (sent with the call) and `tokenAmount` $BRAWL (approve first) to the PulseX pool and
    /// locks the LP for `days_` (30, 90 or 180). Unused PLS and $BRAWL come back. The 1% burn applies to
    /// the $BRAWL moved. `minToken`/`minPls` guard against the price moving.
    function addLiquidity(uint256 tokenAmount, uint256 minToken, uint256 minPls, uint256 days_) external payable nonReentrant returns (uint256 id) {
        multiplier(days_);
        if (tokenAmount == 0 || msg.value == 0) revert Zero();
        uint256 b = reward.balanceOf(address(this));
        reward.transferFrom(msg.sender, address(this), tokenAmount);
        uint256 got = reward.balanceOf(address(this)) - b;
        (uint256 usedTok, uint256 usedPls, uint256 liq) = router.addLiquidityETH{ value: msg.value }(address(reward), got, minToken, minPls, address(this), block.timestamp);
        _update();
        id = _create(msg.sender, liq, days_, false);
        if (got > usedTok) reward.transfer(msg.sender, got - usedTok);
        if (msg.value > usedPls) { (bool ok, ) = msg.sender.call{ value: msg.value - usedPls }(""); if (!ok) revert Refund(); }
    }

    /// @notice Locks LP you already hold (approve first) for `days_` (30, 90 or 180).
    function deposit(uint256 amount, uint256 days_) external nonReentrant returns (uint256 id) {
        multiplier(days_);
        _update();
        id = _create(msg.sender, _pullLp(amount), days_, false);
    }

    /// @notice Locks LP (approve first) for `days_` as a position owned by `beneficiary`, who can claim,
    /// relock and withdraw it like any other (early-exit penalty included). Used for the launch liquidity.
    function depositFor(uint256 amount, uint256 days_, address beneficiary) external nonReentrant returns (uint256 id) {
        if (beneficiary == address(0)) revert Zero();
        multiplier(days_);
        _update();
        id = _create(beneficiary, _pullLp(amount), days_, false);
    }

    /// @notice Stakes LP for `beneficiary` so that nobody can ever withdraw it. It earns $BRAWL rewards at x1.
    function lockForever(uint256 amount, address beneficiary) external nonReentrant returns (uint256 id) {
        if (beneficiary == address(0)) revert Zero();
        _update();
        id = _create(beneficiary, _pullLp(amount), 0, true);
    }

    /// @notice Locks a position again from now, for at least as long as it still had to run.
    function relock(uint256 id, uint256 days_) external {
        Position storage p = _own(id);
        if (p.forever) revert Forever();
        if (p.amount == 0) revert Zero();
        uint256 m = multiplier(days_);
        if (block.timestamp + days_ * 1 days < p.unlockAt) revert Shorter();
        _update(); _settle(p);
        p.start = uint64(block.timestamp); p.unlockAt = uint64(block.timestamp + days_ * 1 days); p.lockDays = uint32(days_);
        _setWeight(p, p.amount * m);
        emit Relocked(id, days_);
    }

    /// @notice Anyone: drops an unlocked position to x1.
    function poke(uint256 id) external {
        Position storage p = pos[id];
        if (p.forever || block.timestamp < p.unlockAt || p.weight == p.amount) return;
        _update(); _settle(p);
        _setWeight(p, p.amount);
    }

    function _takeOut(uint256 id) internal returns (Position storage p, uint256 out) {
        p = _own(id);
        if (p.forever) revert Forever();
        if (p.amount == 0) revert Zero();
        _update(); _settle(p);
        uint256 pen = penaltyOf(id);
        uint256 amt = p.amount;
        _setWeight(p, 0);
        p.amount = 0; totalStaked -= amt;
        if (pen > 0) {
            totalPenalties += pen;
            if (timedWeight > 0) { penPerWeight += pen * 1e36 / timedWeight; bonusReserved += pen; }
            else orphanLp += pen;
        }
        out = amt - pen;
        emit Withdrawn(id, msg.sender, amt, pen);
    }

    /// @notice Takes a position's LP out (after any early-exit penalty) and claims its rewards.
    function withdraw(uint256 id) external nonReentrant {
        (, uint256 out) = _takeOut(id);
        _claim(id);
        lp.transfer(msg.sender, out);
    }

    /// @notice Same as withdraw, but removes the liquidity on PulseX and sends you PLS and $BRAWL.
    function withdrawToTokens(uint256 id, uint256 minToken, uint256 minPls) external nonReentrant {
        (, uint256 out) = _takeOut(id);
        _claim(id);
        router.removeLiquidityETHSupportingFeeOnTransferTokens(address(reward), out, minToken, minPls, msg.sender, block.timestamp);
    }

    function _claim(uint256 id) internal {
        Position storage p = pos[id];
        uint256 r = p.rOwed;
        uint256 l = p.pOwed;
        if (r == 0 && l == 0) return;
        p.rOwed = 0; p.pOwed = 0;
        if (r > 0) { reserved -= r; reward.transfer(p.owner, r); }
        if (l > 0) { bonusReserved -= l; lp.transfer(p.owner, l); }
        emit Claimed(id, p.owner, r, l);
    }

    /// @notice Claims a position's $BRAWL rewards and penalty LP.
    function claim(uint256 id) public nonReentrant {
        Position storage p = _own(id);
        _update(); _settle(p); _claim(id);
    }

    /// @notice Claims every position of yours.
    function claimAll() external nonReentrant {
        _update();
        uint256[] storage list = ids[msg.sender];
        for (uint256 i; i < list.length; i++) { Position storage p = pos[list[i]]; _settle(p); _claim(list[i]); }
    }

    // ---------- treasury ----------
    /// @notice Treasury only: adds `amount` $BRAWL (approve first); everything not yet streamed streams
    /// over the next `days_` days (7 to 365).
    function addRewards(uint256 amount, uint256 days_) external {
        if (msg.sender != treasury) revert NotTreasury();
        if (amount == 0) revert Zero();
        if (days_ < 7 || days_ > 365) revert BadDays();
        _update();
        uint256 before = reward.balanceOf(address(this));
        reward.transferFrom(msg.sender, address(this), amount);
        uint256 got = reward.balanceOf(address(this)) - before;
        uint256 left = block.timestamp < finish ? (finish - block.timestamp) * rate : 0;
        rate = (left + got) / (days_ * 1 days);
        lastUpdate = block.timestamp; finish = block.timestamp + days_ * 1 days;
        reserved += got;
        emit RewardsAdded(got, rate, finish);
    }

    /// @notice Treasury only: takes back stream time that nobody was staking for.
    function reclaimUnassigned() external {
        if (msg.sender != treasury) revert NotTreasury();
        _update();
        uint256 u = unassigned;
        if (u == 0) revert Zero();
        unassigned = 0; reserved -= u;
        reward.transfer(treasury, u);
        emit Reclaimed(u);
    }
}
