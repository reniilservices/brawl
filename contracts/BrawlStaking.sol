// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IERC20 {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// @title Brawl staking: lock $BRAWL for perks and a share of treasury-funded rewards.
/// @notice Lock for 30, 90 or 180 days. While locked your weight is amount × 1, 2 or 3; after the
/// unlock date it counts × 1 until you lock again (anyone can apply that with `poke`).
/// Rewards: the treasury tops up a $BRAWL pot with `addRewards(amount, days)`, which streams evenly
/// over those days to all stakers by weight. Nothing is minted; rewards exist only while the
/// treasury funds them. Stream time when nobody is staking is never assigned and the treasury can
/// take it back. Rewards can be claimed any time; staked tokens come back after the unlock date.
/// The token's 1% burn applies to every transfer: staking, unstaking and each reward claim.
contract BrawlStaking {
    IERC20 public immutable token;
    address public immutable treasury;     // the only wallet that can add rewards or take back unassigned ones

    struct Stake { uint128 amount; uint64 unlockAt; uint16 lockDays; }
    mapping(address => Stake) public stakes;
    mapping(address => uint256) public weightUsed;   // weight currently counted for rewards
    uint256 public totalStaked;
    uint256 public totalWeight;

    // reward stream
    uint256 public rate;            // reward per second
    uint256 public finish;
    uint256 public lastUpdate;
    uint256 public perWeightStored; // reward per unit of weight, scaled by 1e18
    uint256 public unassigned;      // stream time with nobody staking: the treasury can take it back
    uint256 public reserved;        // reward tokens owed or still to stream (never counted as stake)
    mapping(address => uint256) public perWeightPaid;
    mapping(address => uint256) public owed;

    event Staked(address indexed who, uint256 received, uint256 total, uint16 lockDays, uint64 unlockAt);
    event Relocked(address indexed who, uint16 lockDays, uint64 unlockAt);
    event Unstaked(address indexed who, uint256 amount);
    event RewardsAdded(uint256 amount, uint256 rate, uint256 finish);
    event Claimed(address indexed who, uint256 amount);
    event Reclaimed(uint256 amount);

    error BadLock(); error Zero(); error Locked(uint64 unlockAt); error Shorter(); error NotTreasury(); error BadDays();

    constructor(address token_, address treasury_) {
        if (token_ == address(0) || treasury_ == address(0)) revert Zero();
        token = IERC20(token_); treasury = treasury_;
    }

    function multiplier(uint16 lockDays) public pure returns (uint256) {
        if (lockDays == 30) return 1;
        if (lockDays == 90) return 2;
        if (lockDays == 180) return 3;
        revert BadLock();
    }

    // ---------- reward accounting ----------
    function _now() internal view returns (uint256) { return block.timestamp < finish ? block.timestamp : finish; }
    function perWeight() public view returns (uint256) {
        if (totalWeight == 0 || lastUpdate >= _now()) return perWeightStored;
        return perWeightStored + (_now() - lastUpdate) * rate * 1e18 / totalWeight;
    }
    function earned(address who) public view returns (uint256) {
        return owed[who] + weightUsed[who] * (perWeight() - perWeightPaid[who]) / 1e18;
    }
    function _update(address who) internal {
        uint256 t = _now();
        if (t > lastUpdate) {
            if (totalWeight == 0) unassigned += (t - lastUpdate) * rate;
            else perWeightStored += (t - lastUpdate) * rate * 1e18 / totalWeight;
            lastUpdate = t;
        }
        if (who != address(0)) { owed[who] = earned(who); perWeightPaid[who] = perWeightStored; }
    }
    /// The weight a stake should count right now: × lock multiplier while locked, × 1 after.
    function weightOf(address who) public view returns (uint256) {
        Stake memory s = stakes[who];
        if (s.amount == 0) return 0;
        return uint256(s.amount) * (block.timestamp < s.unlockAt ? multiplier(s.lockDays) : 1);
    }
    function _reweigh(address who) internal {
        uint256 w = weightOf(who);
        uint256 old = weightUsed[who];
        if (w != old) { totalWeight = totalWeight + w - old; weightUsed[who] = w; }
    }

    // ---------- staking ----------
    /// Lock `amount` (before the token's burn) for `lockDays` (30, 90 or 180).
    function stake(uint256 amount, uint16 lockDays) external {
        if (amount == 0) revert Zero();
        multiplier(lockDays);
        _update(msg.sender);
        Stake memory s = stakes[msg.sender];
        if (s.amount > 0 && block.timestamp < s.unlockAt && lockDays < s.lockDays) revert Shorter();
        uint256 before = token.balanceOf(address(this));
        token.transferFrom(msg.sender, address(this), amount);
        uint256 got = token.balanceOf(address(this)) - before;      // what arrived after the 1% burn
        uint64 until = uint64(block.timestamp + uint256(lockDays) * 1 days);
        s.amount += uint128(got);
        if (until > s.unlockAt) s.unlockAt = until;
        s.lockDays = lockDays;
        stakes[msg.sender] = s;
        totalStaked += got;
        _reweigh(msg.sender);
        emit Staked(msg.sender, got, s.amount, lockDays, s.unlockAt);
    }

    /// Lock what you already have staked again, from now, to get the multiplier back.
    function relock(uint16 lockDays) external {
        multiplier(lockDays);
        _update(msg.sender);
        Stake memory s = stakes[msg.sender];
        if (s.amount == 0) revert Zero();
        uint64 until = uint64(block.timestamp + uint256(lockDays) * 1 days);
        if (until < s.unlockAt) revert Shorter();
        s.unlockAt = until; s.lockDays = lockDays; stakes[msg.sender] = s;
        _reweigh(msg.sender);
        emit Relocked(msg.sender, lockDays, until);
    }

    /// Applies the × 1 weight to a stake whose lock has ended. Anyone can call it, for anyone.
    function poke(address who) external { _update(who); _reweigh(who); }

    /// Take your stake back once the unlock date has passed. Rewards stay claimable.
    function unstake() external {
        _update(msg.sender);
        Stake memory s = stakes[msg.sender];
        if (s.amount == 0) revert Zero();
        if (block.timestamp < s.unlockAt) revert Locked(s.unlockAt);
        delete stakes[msg.sender];
        totalStaked -= s.amount;
        _reweigh(msg.sender);
        token.transfer(msg.sender, s.amount);
        emit Unstaked(msg.sender, s.amount);
    }

    function claim() public {
        _update(msg.sender);
        uint256 r = owed[msg.sender];
        if (r == 0) return;
        owed[msg.sender] = 0; reserved -= r;
        token.transfer(msg.sender, r);
        emit Claimed(msg.sender, r);
    }

    // ---------- treasury ----------
    /// Treasury only: adds `amount` to the pot (sent from the treasury, approve first) and streams
    /// everything not yet streamed over the next `days_` days.
    function addRewards(uint256 amount, uint256 days_) external {
        if (msg.sender != treasury) revert NotTreasury();
        if (amount == 0) revert Zero();
        if (days_ < 7 || days_ > 365) revert BadDays();
        _update(address(0));
        uint256 before = token.balanceOf(address(this));
        token.transferFrom(msg.sender, address(this), amount);
        uint256 got = token.balanceOf(address(this)) - before;
        uint256 left = block.timestamp < finish ? (finish - block.timestamp) * rate : 0;
        rate = (left + got) / (days_ * 1 days);
        lastUpdate = block.timestamp; finish = block.timestamp + days_ * 1 days;
        reserved += got;
        emit RewardsAdded(got, rate, finish);
    }

    /// Treasury only: takes back stream time that nobody was staking for.
    function reclaimUnassigned() external {
        if (msg.sender != treasury) revert NotTreasury();
        _update(address(0));
        uint256 u = unassigned;
        if (u == 0) revert Zero();
        unassigned = 0; reserved -= u;
        token.transfer(treasury, u);
        emit Reclaimed(u);
    }
}
