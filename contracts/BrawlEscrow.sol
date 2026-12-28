// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title Brawl tournament escrow (PLS)
/// @notice Holds each tournament's PLS entry fees and pays them out by fixed rules.
///
/// Rules the contract enforces, whoever runs the server:
/// - Entries are only taken during a tournament's 1-hour entry window, at that tier's price.
/// - Each pot splits 75% prizes / 15% treasury / 10% buyback reserve.
/// - Prizes go to the top 4 entries (50/28/14/8; shares are rescaled if there are fewer
///   than 4 entries). The operator can only rank entries that actually paid into that pot.
/// - If a pot isn't settled within 24 hours of the tournament start, every player can
///   take back what they paid. Nobody can withdraw a pot any other way, the owner included.
/// - Winnings are credited and withdrawn with claim(), so one failing wallet can't block others.
contract BrawlEscrow {
    uint256 public constant CYCLE = 3 hours;        // a tournament starts every 3 hours (UTC)
    uint256 public constant ENTRY_WINDOW = 1 hours; // entries open for the first hour
    uint256 public constant SETTLE_WINDOW = 24 hours; // after this, unsettled pots refund
    uint256 public constant BPS = 10_000;
    uint256 public constant PRIZE_BPS = 7_500;
    uint256 public constant TREASURY_BPS = 1_500;   // the remaining 10% is the buyback reserve
    uint256 public constant MAX_TIER = 3;

    struct Pot {
        uint128 price;      // price per entry, fixed when the pot's first entry arrives
        uint128 total;      // PLS paid in
        uint32 entries;
        bool settled;
    }

    address public owner;
    address public operator;        // the game server's key: may only settle pots
    address public treasury;
    address public buybackReserve;  // held for a future $BRAWL buy-and-burn
    bool public entriesPaused;

    mapping(uint8 => uint128) public tierPrice;                 // tier 1..3, in wei
    mapping(bytes32 => Pot) public pots;                         // potId => pot
    mapping(bytes32 => mapping(bytes32 => address)) public entrantOf; // potId => entry ref => player
    mapping(bytes32 => mapping(address => uint256)) public paidBy;    // potId => player => PLS paid
    mapping(address => uint256) public credit;                   // claimable PLS

    uint256 private locked = 1;

    event Entered(uint64 indexed start, uint8 indexed tier, bytes32 indexed ref, address player, uint256 amount);
    event Settled(uint64 indexed start, uint8 indexed tier, bytes32[] ranked, uint256 prizes, uint256 treasuryCut, uint256 buybackCut);
    event Refunded(uint64 indexed start, uint8 indexed tier, address indexed player, uint256 amount);
    event Claimed(address indexed to, uint256 amount);
    event TierPrice(uint8 indexed tier, uint128 price);
    event Roles(address operator, address treasury, address buybackReserve);
    event Paused(bool paused);
    event OwnerChanged(address owner);

    error NotOwner();
    error NotOperator();
    error BadTier();
    error BadStart();
    error EntriesClosed();
    error WrongAmount();
    error RefUsed();
    error AlreadySettled();
    error TooEarly();
    error TooLate();
    error BadRanking();
    error NothingToClaim();
    error TransferFailed();
    error ZeroAddress();

    modifier onlyOwner() { if (msg.sender != owner) revert NotOwner(); _; }
    modifier nonReentrant() { require(locked == 1, "reentrant"); locked = 2; _; locked = 1; }

    constructor(address operator_, address treasury_, address buyback_, uint128[3] memory prices) {
        owner = msg.sender;
        _setRoles(operator_, treasury_, buyback_);
        for (uint8 t = 1; t <= MAX_TIER; t++) { tierPrice[t] = prices[t - 1]; emit TierPrice(t, prices[t - 1]); }
        emit OwnerChanged(msg.sender);
    }

    // ---------- players ----------

    /// @notice Pay one entry into the tournament that started at `start` (unix seconds).
    /// @param ref a unique id the game picks for this entry (it links the payment to the pod).
    function enter(uint64 start, uint8 tier, bytes32 ref) external payable nonReentrant {
        if (entriesPaused) revert EntriesClosed();
        if (tier == 0 || tier > MAX_TIER) revert BadTier();
        if (start % CYCLE != 0) revert BadStart();
        if (block.timestamp < start || block.timestamp >= start + ENTRY_WINDOW) revert EntriesClosed();
        bytes32 id = potId(start, tier);
        Pot storage p = pots[id];
        if (p.entries == 0) {
            uint128 price = tierPrice[tier];
            if (price == 0) revert BadTier();
            p.price = price;
        }
        if (msg.value != p.price) revert WrongAmount();
        if (ref == bytes32(0) || entrantOf[id][ref] != address(0)) revert RefUsed();
        entrantOf[id][ref] = msg.sender;
        paidBy[id][msg.sender] += msg.value;
        p.total += uint128(msg.value);
        p.entries += 1;
        emit Entered(start, tier, ref, msg.sender, msg.value);
    }

    /// @notice If a pot wasn't settled within 24 hours, take back what you paid into it.
    function refund(uint64 start, uint8 tier) external nonReentrant {
        bytes32 id = potId(start, tier);
        Pot storage p = pots[id];
        if (p.settled) revert AlreadySettled();
        if (block.timestamp < uint256(start) + SETTLE_WINDOW) revert TooEarly();
        uint256 amt = paidBy[id][msg.sender];
        if (amt == 0) revert NothingToClaim();
        paidBy[id][msg.sender] = 0;
        credit[msg.sender] += amt;
        emit Refunded(start, tier, msg.sender, amt);
    }

    /// @notice Withdraw everything credited to you (prizes, refunds, treasury or reserve share).
    function claim() external nonReentrant {
        uint256 amt = credit[msg.sender];
        if (amt == 0) revert NothingToClaim();
        credit[msg.sender] = 0;
        (bool ok, ) = payable(msg.sender).call{value: amt}("");
        if (!ok) revert TransferFailed();
        emit Claimed(msg.sender, amt);
    }

    // ---------- game server ----------

    /// @notice Pay out a pot. `ranked` lists entry refs from 1st place down: exactly
    /// min(4, entries) refs, each paid into this pot, no repeats.
    function settle(uint64 start, uint8 tier, bytes32[] calldata ranked) external nonReentrant {
        if (msg.sender != operator) revert NotOperator();
        bytes32 id = potId(start, tier);
        Pot storage p = pots[id];
        if (p.entries == 0) revert BadRanking();
        if (p.settled) revert AlreadySettled();
        if (block.timestamp < uint256(start) + ENTRY_WINDOW) revert TooEarly();
        if (block.timestamp >= uint256(start) + SETTLE_WINDOW) revert TooLate();
        uint256 n = p.entries < 4 ? p.entries : 4;
        if (ranked.length != n) revert BadRanking();
        p.settled = true;

        uint256 total = p.total;
        uint256 prizes = total * PRIZE_BPS / BPS;
        uint256 treasuryCut = total * TREASURY_BPS / BPS;
        uint16[4] memory share = [uint16(5_000), 2_800, 1_400, 800];
        uint256 shareSum;
        for (uint256 i = 0; i < n; i++) shareSum += share[i];
        uint256 paid;
        for (uint256 i = 0; i < n; i++) {
            address who = entrantOf[id][ranked[i]];
            if (who == address(0)) revert BadRanking();
            for (uint256 j = 0; j < i; j++) if (ranked[j] == ranked[i]) revert BadRanking();
            uint256 amt = prizes * share[i] / shareSum;
            credit[who] += amt;
            paid += amt;
        }
        credit[treasury] += treasuryCut;
        uint256 buybackCut = total - paid - treasuryCut; // 10% plus rounding dust
        credit[buybackReserve] += buybackCut;
        emit Settled(start, tier, ranked, paid, treasuryCut, buybackCut);
    }

    // ---------- owner (no access to pots) ----------

    function setTierPrice(uint8 tier, uint128 price) external onlyOwner {
        if (tier == 0 || tier > MAX_TIER) revert BadTier();
        tierPrice[tier] = price; // pots already open keep the price they started with
        emit TierPrice(tier, price);
    }
    function setRoles(address operator_, address treasury_, address buyback_) external onlyOwner { _setRoles(operator_, treasury_, buyback_); }
    function pauseEntries(bool paused) external onlyOwner { entriesPaused = paused; emit Paused(paused); }
    function transferOwnership(address to) external onlyOwner { if (to == address(0)) revert ZeroAddress(); owner = to; emit OwnerChanged(to); }

    // ---------- views ----------

    function potId(uint64 start, uint8 tier) public pure returns (bytes32) { return keccak256(abi.encode(start, tier)); }
    function potOf(uint64 start, uint8 tier) external view returns (Pot memory) { return pots[potId(start, tier)]; }

    function _setRoles(address operator_, address treasury_, address buyback_) private {
        if (operator_ == address(0) || treasury_ == address(0) || buyback_ == address(0)) revert ZeroAddress();
        operator = operator_; treasury = treasury_; buybackReserve = buyback_;
        emit Roles(operator_, treasury_, buyback_);
    }

    receive() external payable { revert WrongAmount(); }
}
