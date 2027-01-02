// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IERC20F {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

interface INFTF {
    function ownerOf(uint256 id) external view returns (address);
}

/// @title Brawl Fighter rewards. No owner.
/// @notice The treasury adds $BRAWL with addRewards(amount, days); it streams out every second and is
/// split equally between all 369 Brawl Fighters. Whoever owns a fighter when they claim gets everything
/// that fighter has earned and not yet claimed, so unclaimed rewards move with the NFT when it is sold.
/// A fighter that hasn't been minted yet still earns its share; it waits for the fighter's first owner.
/// Nothing is minted: when the pot runs dry, rewards pause until the next top-up. Nobody can take the
/// tokens back out: they can only be claimed by fighter owners.
contract BrawlFighterRewards {
    IERC20F public immutable reward;      // $BRAWL
    INFTF public immutable nft;           // Brawl Fighters
    address public immutable treasury;

    uint256 public constant FIGHTERS = 369;

    uint256 public rate;                  // $BRAWL per second, scaled 1e18
    uint256 public finish;                // stream end
    uint256 public lastUpdate;
    uint256 public perFighter;            // $BRAWL earned by each fighter since the start, scaled 1e18
    mapping(uint256 => uint256) public paid;      // perFighter already claimed, per fighter

    uint256 public totalAdded;            // $BRAWL received (after the 1% transfer burn)
    uint256 public totalClaimed;
    uint256 private locked = 1;

    event RewardsAdded(uint256 amount, uint256 rate, uint256 finish);
    event Claimed(address indexed owner, uint256 indexed id, uint256 amount);

    error NotTreasury(); error Zero(); error BadDays(); error BadId(); error NotOwner(); error Reentry();

    constructor(address reward_, address nft_, address treasury_) {
        reward = IERC20F(reward_); nft = INFTF(nft_); treasury = treasury_;
    }

    modifier nonReentrant() { if (locked != 1) revert Reentry(); locked = 2; _; locked = 1; }

    function _to() private view returns (uint256) { return block.timestamp < finish ? block.timestamp : finish; }

    /// @notice Each fighter's running total, scaled 1e18.
    function perFighterNow() public view returns (uint256) {
        uint256 t = _to();
        if (t <= lastUpdate) return perFighter;
        return perFighter + (t - lastUpdate) * rate / FIGHTERS;
    }

    function _update() private {
        uint256 t = _to();
        if (t > lastUpdate) { perFighter += (t - lastUpdate) * rate / FIGHTERS; lastUpdate = t; }
    }

    /// @notice $BRAWL (in wei) fighter `id` can claim now, before the 1% transfer burn.
    function earned(uint256 id) public view returns (uint256) {
        if (id == 0 || id > FIGHTERS) revert BadId();
        return (perFighterNow() - paid[id]) / 1e18;
    }

    function earnedMany(uint256[] calldata ids) external view returns (uint256[] memory out, uint256 total) {
        out = new uint256[](ids.length);
        for (uint256 i; i < ids.length; i++) { out[i] = earned(ids[i]); total += out[i]; }
    }

    /// @notice $BRAWL (in wei, 18 decimals) each fighter earns per day right now.
    function dailyPerFighter() external view returns (uint256) {
        return block.timestamp < finish ? rate * 1 days / FIGHTERS / 1e18 : 0;
    }

    /// @notice Claims for every fighter in `ids`. You must own each one.
    function claim(uint256[] calldata ids) external nonReentrant returns (uint256 total) {
        _update();
        for (uint256 i; i < ids.length; i++) {
            uint256 id = ids[i];
            if (id == 0 || id > FIGHTERS) revert BadId();
            if (nft.ownerOf(id) != msg.sender) revert NotOwner();
            uint256 amt = (perFighter - paid[id]) / 1e18;
            paid[id] += amt * 1e18;                     // dust below 1 wei stays for next time
            if (amt != 0) { total += amt; emit Claimed(msg.sender, id, amt); }
        }
        if (total == 0) revert Zero();
        totalClaimed += total;
        reward.transfer(msg.sender, total);
    }

    /// @notice Treasury only: adds $BRAWL and (re)starts the stream for `days_` days (7 to 365).
    /// Anything still left from an earlier top-up is spread over the new period too.
    function addRewards(uint256 amount, uint256 days_) external nonReentrant {
        if (msg.sender != treasury) revert NotTreasury();
        if (amount == 0) revert Zero();
        if (days_ < 7 || days_ > 365) revert BadDays();
        _update();
        uint256 before = reward.balanceOf(address(this));
        reward.transferFrom(msg.sender, address(this), amount);
        uint256 got = reward.balanceOf(address(this)) - before;
        uint256 left = block.timestamp < finish ? (finish - block.timestamp) * rate : 0;
        rate = (left + got * 1e18) / (days_ * 1 days);
        lastUpdate = block.timestamp; finish = block.timestamp + days_ * 1 days;
        totalAdded += got;
        emit RewardsAdded(got, rate / 1e18, finish);
    }
}
