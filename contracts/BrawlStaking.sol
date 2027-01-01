// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IERC20 {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// @title Brawl staking: lock $BRAWL to unlock perks in the game. Pays no yield.
/// @notice Lock for 30, 90 or 180 days. Your weight (amount × 1, 2 or 3 by lock length) sets your
/// perk tier in Brawl. Adding more keeps the longest lock and the latest unlock date. After the
/// unlock date you can take everything back. No owner, no admin, no fees beyond the token's own
/// 1% burn (paid once going in and once coming out).
contract BrawlStaking {
    IERC20 public immutable token;

    struct Stake { uint128 amount; uint64 unlockAt; uint16 lockDays; }
    mapping(address => Stake) public stakes;
    uint256 public totalStaked;

    event Staked(address indexed who, uint256 received, uint256 total, uint16 lockDays, uint64 unlockAt);
    event Unstaked(address indexed who, uint256 amount);

    error BadLock();
    error Zero();
    error Locked(uint64 unlockAt);
    error Shorter();

    constructor(address token_) { if (token_ == address(0)) revert Zero(); token = IERC20(token_); }

    function multiplier(uint16 lockDays) public pure returns (uint256) {
        if (lockDays == 30) return 1;
        if (lockDays == 90) return 2;
        if (lockDays == 180) return 3;
        revert BadLock();
    }

    /// Lock `amount` (before the token's burn) for `lockDays` (30, 90 or 180).
    function stake(uint256 amount, uint16 lockDays) external {
        if (amount == 0) revert Zero();
        multiplier(lockDays);
        Stake memory s = stakes[msg.sender];
        if (s.amount > 0 && lockDays < s.lockDays) revert Shorter();
        uint256 before = token.balanceOf(address(this));
        token.transferFrom(msg.sender, address(this), amount);
        uint256 got = token.balanceOf(address(this)) - before;     // what arrived after the 1% burn
        uint64 until = uint64(block.timestamp + uint256(lockDays) * 1 days);
        s.amount += uint128(got);
        if (until > s.unlockAt) s.unlockAt = until;
        s.lockDays = lockDays;
        stakes[msg.sender] = s;
        totalStaked += got;
        emit Staked(msg.sender, got, s.amount, lockDays, s.unlockAt);
    }

    /// Take everything back once the unlock date has passed.
    function unstake() external {
        Stake memory s = stakes[msg.sender];
        if (s.amount == 0) revert Zero();
        if (block.timestamp < s.unlockAt) revert Locked(s.unlockAt);
        delete stakes[msg.sender];
        totalStaked -= s.amount;
        token.transfer(msg.sender, s.amount);
        emit Unstaked(msg.sender, s.amount);
    }

    /// Perk weight: staked amount × lock multiplier. Counts while the tokens stay staked.
    function weightOf(address who) external view returns (uint256) {
        Stake memory s = stakes[who];
        return s.amount == 0 ? 0 : uint256(s.amount) * multiplier(s.lockDays);
    }
}
