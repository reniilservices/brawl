// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IERC20L {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// @title Brawl LP farm: stake the $BRAWL/WPLS PulseX LP token, earn $BRAWL the treasury adds.
/// @notice Rewards: the treasury tops up a $BRAWL pot with addRewards(amount, days), which streams
/// evenly over those days to everyone staking LP, in proportion to their LP. Nothing is minted.
/// Stream time with nobody staking is never assigned and only the treasury can take it back.
/// Normal stakes can be withdrawn any time. Locked stakes (lockForever) can NEVER be withdrawn, by
/// anyone: that liquidity stays in the pool for good, but its rewards can still be claimed by the
/// wallet it was locked for. The launch liquidity is locked this way.
/// Rewards are paid in $BRAWL, so the token's 1% burn applies to each claim. No owner.
contract BrawlLPRewards {
    IERC20L public immutable lp;
    IERC20L public immutable reward;
    address public immutable treasury;

    uint256 public totalStaked;
    uint256 public totalLocked;
    mapping(address => uint256) public staked;   // all LP counted for a wallet, locked included
    mapping(address => uint256) public locked;   // part of `staked` that can never be withdrawn

    uint256 public rate;            // reward per second
    uint256 public finish;
    uint256 public lastUpdate;
    uint256 public perTokenStored;  // reward per LP token, scaled by 1e18
    uint256 public unassigned;      // stream time with nobody staking
    uint256 public reserved;        // reward tokens owed or still to stream
    mapping(address => uint256) public perTokenPaid;
    mapping(address => uint256) public owed;

    event Staked(address indexed who, uint256 amount);
    event LockedForever(address indexed from, address indexed beneficiary, uint256 amount);
    event Withdrawn(address indexed who, uint256 amount);
    event Claimed(address indexed who, uint256 amount);
    event RewardsAdded(uint256 amount, uint256 rate, uint256 finish);
    event Reclaimed(uint256 amount);

    error Zero(); error TooMuch(); error NotTreasury(); error BadDays();

    constructor(address lp_, address reward_, address treasury_) {
        if (lp_ == address(0) || reward_ == address(0) || treasury_ == address(0)) revert Zero();
        lp = IERC20L(lp_); reward = IERC20L(reward_); treasury = treasury_;
    }

    // ---------- accounting ----------
    function _now() internal view returns (uint256) { return block.timestamp < finish ? block.timestamp : finish; }
    function perToken() public view returns (uint256) {
        if (totalStaked == 0 || lastUpdate >= _now()) return perTokenStored;
        return perTokenStored + (_now() - lastUpdate) * rate * 1e18 / totalStaked;
    }
    function earned(address who) public view returns (uint256) {
        return owed[who] + staked[who] * (perToken() - perTokenPaid[who]) / 1e18;
    }
    function _update(address who) internal {
        uint256 t = _now();
        if (t > lastUpdate) {
            if (totalStaked == 0) unassigned += (t - lastUpdate) * rate;
            else perTokenStored += (t - lastUpdate) * rate * 1e18 / totalStaked;
            lastUpdate = t;
        }
        if (who != address(0)) { owed[who] = earned(who); perTokenPaid[who] = perTokenStored; }
    }
    function _pull(uint256 amount) internal returns (uint256 got) {
        uint256 b = lp.balanceOf(address(this));
        lp.transferFrom(msg.sender, address(this), amount);
        got = lp.balanceOf(address(this)) - b;
        if (got == 0) revert Zero();
    }

    // ---------- stakers ----------
    function stake(uint256 amount) external {
        if (amount == 0) revert Zero();
        _update(msg.sender);
        uint256 got = _pull(amount);
        staked[msg.sender] += got; totalStaked += got;
        emit Staked(msg.sender, got);
    }

    /// @notice Stakes LP for `beneficiary` so it can never be withdrawn. Its rewards go to `beneficiary`.
    function lockForever(uint256 amount, address beneficiary) external {
        if (amount == 0 || beneficiary == address(0)) revert Zero();
        _update(beneficiary);
        uint256 got = _pull(amount);
        staked[beneficiary] += got; locked[beneficiary] += got;
        totalStaked += got; totalLocked += got;
        emit LockedForever(msg.sender, beneficiary, got);
    }

    /// @notice Takes back LP you staked normally (never locked LP).
    function withdraw(uint256 amount) public {
        if (amount == 0) revert Zero();
        if (amount > staked[msg.sender] - locked[msg.sender]) revert TooMuch();
        _update(msg.sender);
        staked[msg.sender] -= amount; totalStaked -= amount;
        lp.transfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    function claim() public {
        _update(msg.sender);
        uint256 r = owed[msg.sender];
        if (r == 0) return;
        owed[msg.sender] = 0; reserved -= r;
        reward.transfer(msg.sender, r);
        emit Claimed(msg.sender, r);
    }

    /// @notice Withdraws everything you can and claims your rewards.
    function exit() external {
        uint256 free = staked[msg.sender] - locked[msg.sender];
        if (free > 0) withdraw(free);
        claim();
    }

    // ---------- treasury ----------
    /// @notice Treasury only: adds `amount` $BRAWL (approve first) and streams everything not yet
    /// streamed over the next `days_` days.
    function addRewards(uint256 amount, uint256 days_) external {
        if (msg.sender != treasury) revert NotTreasury();
        if (amount == 0) revert Zero();
        if (days_ < 7 || days_ > 365) revert BadDays();
        _update(address(0));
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
        _update(address(0));
        uint256 u = unassigned;
        if (u == 0) revert Zero();
        unassigned = 0; reserved -= u;
        reward.transfer(treasury, u);
        emit Reclaimed(u);
    }
}
