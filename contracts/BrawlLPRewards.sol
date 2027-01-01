// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IERC20L {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// @title Brawl liquidity rewards: stake the $BRAWL/WPLS PulseX LP token, earn $BRAWL from a fixed pot.
/// @notice A one-off, time-limited campaign to deepen the pool. The treasury funds the pot, then
/// `start(days)` spreads it evenly over that time among everyone staking LP, in proportion to their
/// stake. Nothing is minted. LP can be taken out at any time. Reward time when nobody is staking
/// is never assigned; after the campaign ends that unassigned part can only go back to the treasury.
/// Rewards are paid in $BRAWL, so the token's 1% burn applies to each payout.
contract BrawlLPRewards {
    IERC20L public immutable lp;
    IERC20L public immutable reward;
    address public immutable treasury;
    address public immutable starter;

    uint256 public rate;            // reward per second (18 decimals of reward token)
    uint256 public start_;
    uint256 public finish;
    uint256 public lastUpdate;
    uint256 public perTokenStored;  // reward per LP token, scaled by 1e18
    uint256 public totalStaked;
    uint256 public assigned;        // reward assigned to stakers so far
    uint256 public paid;            // reward paid out so far
    uint256 public pot;             // reward the campaign started with
    bool public swept;

    mapping(address => uint256) public staked;
    mapping(address => uint256) public perTokenPaid;
    mapping(address => uint256) public owed;

    event Started(uint256 pot, uint256 start, uint256 finish);
    event Staked(address indexed who, uint256 amount);
    event Withdrawn(address indexed who, uint256 amount);
    event Claimed(address indexed who, uint256 amount);
    event Swept(uint256 amount);

    error NotStarter(); error Started_(); error NotStarted(); error Zero(); error TooMuch(); error NotEnded(); error BadDays();

    constructor(address lp_, address reward_, address treasury_) {
        if (lp_ == address(0) || reward_ == address(0) || treasury_ == address(0)) revert Zero();
        lp = IERC20L(lp_); reward = IERC20L(reward_); treasury = treasury_; starter = msg.sender;
    }

    function _now() internal view returns (uint256) { return block.timestamp < finish ? block.timestamp : finish; }
    function perToken() public view returns (uint256) {
        if (totalStaked == 0 || start_ == 0) return perTokenStored;
        return perTokenStored + (_now() - lastUpdate) * rate * 1e18 / totalStaked;
    }
    function earned(address who) public view returns (uint256) {
        return owed[who] + staked[who] * (perToken() - perTokenPaid[who]) / 1e18;
    }
    modifier update(address who) {
        if (start_ != 0) {
            uint256 t = _now();
            if (totalStaked > 0) { uint256 add = (t - lastUpdate) * rate; assigned += add; perTokenStored += add * 1e18 / totalStaked; }
            lastUpdate = t;
        }
        if (who != address(0)) { owed[who] = earned(who); perTokenPaid[who] = perTokenStored; }
        _;
    }

    /// Starts the campaign with whatever reward tokens this contract holds. Once only.
    function start(uint256 days_) external update(address(0)) {
        if (msg.sender != starter) revert NotStarter();
        if (start_ != 0) revert Started_();
        if (days_ < 7 || days_ > 730) revert BadDays();
        pot = reward.balanceOf(address(this));
        if (pot == 0) revert Zero();
        rate = pot / (days_ * 1 days);
        start_ = block.timestamp; lastUpdate = block.timestamp; finish = block.timestamp + days_ * 1 days;
        emit Started(pot, start_, finish);
    }

    function stake(uint256 amount) external update(msg.sender) {
        if (start_ == 0) revert NotStarted();
        if (amount == 0) revert Zero();
        uint256 b = lp.balanceOf(address(this));
        lp.transferFrom(msg.sender, address(this), amount);
        uint256 got = lp.balanceOf(address(this)) - b;
        staked[msg.sender] += got; totalStaked += got;
        emit Staked(msg.sender, got);
    }

    function withdraw(uint256 amount) public update(msg.sender) {
        if (amount == 0) revert Zero();
        if (amount > staked[msg.sender]) revert TooMuch();
        staked[msg.sender] -= amount; totalStaked -= amount;
        lp.transfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    function claim() public update(msg.sender) {
        uint256 r = owed[msg.sender];
        if (r == 0) return;
        owed[msg.sender] = 0; paid += r;
        reward.transfer(msg.sender, r);
        emit Claimed(msg.sender, r);
    }

    function exit() external { withdraw(staked[msg.sender]); claim(); }

    /// After the campaign: reward time that nobody was staking for goes back to the treasury.
    function sweepUnassigned() external update(address(0)) {
        if (start_ == 0 || block.timestamp < finish) revert NotEnded();
        if (swept) revert Started_();
        swept = true;
        uint256 free = pot - assigned;            // rounding dust stays put
        if (free > 0) reward.transfer(treasury, free);
        emit Swept(free);
    }
}
