// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title Brawl tournament escrow (PLS)
/// @notice Holds each tournament's PLS entry fees and pays them out by fixed rules.
///
/// Rules the contract enforces, whoever runs the server:
/// - Entries are only taken during a tournament's 1-hour entry window.
/// - A player's first pod in a pot costs the tier price; each extra pod costs 10% more than the
///   one before (2nd +10%, 3rd +20%, ...). The extra goes to the treasury.
/// - Of every pod's base price, 85% is the pod's 3 fight stakes, 10% goes to the treasury and
///   5% to the $BRAWL launch pool. Each fight's winner takes both stakes. The operator reports
///   each entry's winnings, which must add up to 85% of the base price of the pods that played
///   (less at most a few wei of rounding, which goes to the treasury), and no entry can get more
///   than 1.7x its base price (3 wins).
/// - A pod that sits out (no opponent: an odd number of pods, or one wallet holding most of
///   them) gets back exactly what was paid for it, extra-pod charge included.
/// - If a pot isn't settled within 24 hours of the tournament start, every player can
///   take back what they paid. Nobody can withdraw a pot any other way, the owner included.
/// - Winnings are credited and withdrawn with claim(), so one failing wallet can't block others.
contract BrawlEscrow {
    uint256 public constant CYCLE = 3 hours;        // a tournament starts every 3 hours (UTC)
    uint256 public constant ENTRY_WINDOW = 1 hours; // entries open for the first hour
    uint256 public constant SETTLE_WINDOW = 24 hours; // after this, unsettled pots refund
    uint256 public constant BPS = 10_000;
    uint256 public constant STAKES_BPS = 8_500;     // 85% of each base price is fight stakes (paid to winners)
    uint256 public constant LAUNCH_POOL_BPS = 500;  // 5% to the $BRAWL launch pool; the treasury gets 10% + extra-pod charges
    uint256 public constant EXTRA_POD_BPS = 1_000;  // each extra pod costs 10% more than the one before
    uint256 public constant MAX_WIN_BPS = 17_000;   // 3 wins = 6 stakes = 1.7x the base price
    uint256 public constant ROUNDS = 3;             // stakes per pod
    uint256 public constant MAX_TIER = 3;

    struct Pot {
        uint128 price;      // base price per pod, fixed when the pot's first entry arrives
        uint128 total;      // PLS paid in (base prices + extra-pod charges)
        uint32 entries;
        bool settled;
    }

    address public owner;
    address public operator;        // the game server's key: may only settle pots
    address public treasury;
    address public launchPool;      // funds the $BRAWL launch
    bool public entriesPaused;

    mapping(uint8 => uint128) public tierPrice;                 // tier 1..3, in wei
    mapping(bytes32 => Pot) public pots;                         // potId => pot
    mapping(bytes32 => mapping(bytes32 => address)) public entrantOf; // potId => entry ref => player
    mapping(bytes32 => mapping(address => uint256)) public paidBy;    // potId => player => PLS paid
    mapping(bytes32 => mapping(address => uint32)) public podsBy;     // potId => player => pods entered
    mapping(bytes32 => mapping(bytes32 => uint256)) public paidFor;   // potId => entry ref => PLS paid for that pod
    mapping(address => uint256) public credit;                   // claimable PLS

    uint256 private locked = 1;

    event Entered(uint64 indexed start, uint8 indexed tier, bytes32 indexed ref, address player, uint256 amount);
    event Settled(uint64 indexed start, uint8 indexed tier, uint256 winnings, uint256 treasuryCut, uint256 launchPoolCut);
    event SatOut(uint64 indexed start, uint8 indexed tier, bytes32 indexed ref, address player, uint256 amount);
    event Refunded(uint64 indexed start, uint8 indexed tier, address indexed player, uint256 amount);
    event Claimed(address indexed to, uint256 amount);
    event TierPrice(uint8 indexed tier, uint128 price);
    event Roles(address operator, address treasury, address launchPool);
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

    constructor(address operator_, address treasury_, address launchPool_, uint128[3] memory prices) {
        owner = msg.sender;
        _setRoles(operator_, treasury_, launchPool_);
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
        if (msg.value != priceFor(p.price, podsBy[id][msg.sender])) revert WrongAmount();
        if (ref == bytes32(0) || entrantOf[id][ref] != address(0)) revert RefUsed();
        entrantOf[id][ref] = msg.sender;
        podsBy[id][msg.sender] += 1;
        paidBy[id][msg.sender] += msg.value;
        paidFor[id][ref] = msg.value;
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

    // Pods that sat out (no opponent, or never registered as a pod) get back exactly what was paid for them.
    function _refundOut(bytes32 id, uint64 start, uint8 tier, bytes32[] calldata out) private returns (uint256 outPaid) {
        for (uint256 i = 0; i < out.length; i++) {
            address who = entrantOf[id][out[i]];
            if (who == address(0) || (i > 0 && out[i] <= out[i - 1])) revert BadRanking();   // known, sorted, no repeats
            uint256 a = paidFor[id][out[i]];
            credit[who] += a;
            outPaid += a;
            emit SatOut(start, tier, out[i], who, a);
        }
    }

    // Credits each played entry's winnings: known entries, at most `cap` each, `refs` sorted (so no
    // repeats) and none of them a pod that sat out (both lists are sorted, so one pass checks this).
    function _payWinners(bytes32 id, uint256 cap, bytes32[] calldata refs, uint256[] calldata amounts, bytes32[] calldata out) private returns (uint256 paid) {
        uint256 k;
        for (uint256 i = 0; i < refs.length; i++) {
            address who = entrantOf[id][refs[i]];
            if (who == address(0) || amounts[i] > cap || (i > 0 && refs[i] <= refs[i - 1])) revert BadRanking();
            while (k < out.length && out[k] < refs[i]) k++;
            if (k < out.length && out[k] == refs[i]) revert BadRanking();
            credit[who] += amounts[i];
            paid += amounts[i];
        }
    }

    // ---------- game server ----------

    /// @notice Pay out a pot. `refs` and `amounts` give each played entry's fight winnings, with
    /// `refs` in ascending order (entries that won nothing can be left out). The amounts must add
    /// up to 85% of the played pods' base price, less rounding. `out` (ascending) lists the pods
    /// that sat out; each gets back exactly what was paid for it.
    function settle(uint64 start, uint8 tier, bytes32[] calldata refs, uint256[] calldata amounts, bytes32[] calldata out) external nonReentrant {
        if (msg.sender != operator) revert NotOperator();
        bytes32 id = potId(start, tier);
        Pot storage p = pots[id];
        if (p.entries == 0) revert BadRanking();
        if (p.settled) revert AlreadySettled();
        if (block.timestamp < uint256(start) + ENTRY_WINDOW) revert TooEarly();
        if (block.timestamp >= uint256(start) + SETTLE_WINDOW) revert TooLate();
        if (refs.length != amounts.length || refs.length + out.length > p.entries) revert BadRanking();
        p.settled = true;

        uint256 outPaid = _refundOut(id, start, tier, out);
        uint256 paid = _payWinners(id, uint256(p.price) * MAX_WIN_BPS / BPS, refs, amounts, out);
        _houseShares(start, tier, uint256(p.price) * (uint256(p.entries) - out.length), uint256(p.entries) - out.length, uint256(p.total) - outPaid, paid);
    }

    // Checks the winnings against 85% of the played pods' base price and credits the house shares.
    // `kept` is what the pot holds after the sat-out refunds.
    function _houseShares(uint64 start, uint8 tier, uint256 base, uint256 played, uint256 kept, uint256 paid) private {
        uint256 stakes = base * STAKES_BPS / BPS;
        // 85% doesn't always split into whole-wei stakes: allow up to 1 wei short per stake.
        if (paid > stakes || stakes - paid > played * ROUNDS) revert BadRanking();
        uint256 poolCut = base * LAUNCH_POOL_BPS / BPS;
        uint256 treasuryCut = kept - paid - poolCut;   // 10% + extra-pod charges + rounding
        credit[launchPool] += poolCut;
        credit[treasury] += treasuryCut;
        emit Settled(start, tier, paid, treasuryCut, poolCut);
    }

    // ---------- owner (no access to pots) ----------

    function setTierPrice(uint8 tier, uint128 price) external onlyOwner {
        if (tier == 0 || tier > MAX_TIER) revert BadTier();
        tierPrice[tier] = price; // pots already open keep the price they started with
        emit TierPrice(tier, price);
    }
    function setRoles(address operator_, address treasury_, address launchPool_) external onlyOwner { _setRoles(operator_, treasury_, launchPool_); }
    function pauseEntries(bool paused) external onlyOwner { entriesPaused = paused; emit Paused(paused); }
    function transferOwnership(address to) external onlyOwner { if (to == address(0)) revert ZeroAddress(); owner = to; emit OwnerChanged(to); }

    // ---------- views ----------

    function potId(uint64 start, uint8 tier) public pure returns (bytes32) { return keccak256(abi.encode(start, tier)); }
    /// @notice Price of a player's next pod, given the base price and how many pods they already entered.
    function priceFor(uint256 base, uint32 podsAlready) public pure returns (uint256) { return base * (BPS + EXTRA_POD_BPS * podsAlready) / BPS; }
    /// @notice What `player` pays for their next pod in this tournament and tier.
    function nextPrice(uint64 start, uint8 tier, address player) external view returns (uint256) {
        bytes32 id = potId(start, tier);
        uint256 base = pots[id].entries == 0 ? tierPrice[tier] : pots[id].price;
        return priceFor(base, podsBy[id][player]);
    }
    function potOf(uint64 start, uint8 tier) external view returns (Pot memory) { return pots[potId(start, tier)]; }

    function _setRoles(address operator_, address treasury_, address launchPool_) private {
        if (operator_ == address(0) || treasury_ == address(0) || launchPool_ == address(0)) revert ZeroAddress();
        operator = operator_; treasury = treasury_; launchPool = launchPool_;
        emit Roles(operator_, treasury_, launchPool_);
    }

    receive() external payable { revert WrongAmount(); }
}
