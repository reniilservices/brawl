// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title Brawl escrow: tournaments and Versus, paid in PLS or $BRAWL
/// @notice Holds entry fees and Versus stakes and pays them out by fixed rules.
///
/// Currencies: tournament tiers 1-3 are paid in PLS, tiers 4-6 in $BRAWL (set once with setToken).
/// $BRAWL burns 1% on every transfer, so a $BRAWL pot counts what actually arrived, and winners
/// and refunds are paid from that; each payout burns 1% again when claimed.
///
/// Rules the contract enforces, whoever runs the server:
/// - Entries are only taken during a tournament's 1-hour entry window.
/// - A player's first pod in a pot costs the tier price; each extra pod costs 10% more than the
///   one before (2nd +10%, 3rd +20%, ...). The extra goes to the treasury.
/// - Of every pod's base price, 90% is the pod's 3 fight stakes and 10% goes to the treasury.
///   Each fight's winner takes both stakes. The operator reports each entry's winnings, which
///   must add up to 90% of the base price of the pods that played
///   (less at most a few wei of rounding, which goes to the treasury), and no entry can get more
///   than 1.8x its base price (3 wins).
/// - A pod that sits out (no opponent: an odd number of pods, or one wallet holding most of
///   them) gets back exactly what was paid for it, extra-pod charge included.
/// - If a pot isn't settled within 24 hours of the tournament start, every player can
///   take back what they paid. Nobody can withdraw a pot any other way, the owner included.
/// - Winnings are credited and withdrawn with claim() (PLS) or claimToken() ($BRAWL), so one
///   failing wallet can't block others.
/// Versus (1v1, 2v2 or 3v3): a player opens an offer by paying a tier's stake; another player
/// joins by paying the same stake in the same currency. The operator reports the winner, who gets
/// 90% of both stakes; 10% goes to the treasury. An unmatched offer can be cancelled by its maker
/// for a full refund; a matched one not settled within 24 hours refunds both players.
interface IERC20E {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

contract BrawlEscrow {
    uint256 public constant CYCLE = 3 hours;        // a tournament starts every 3 hours (UTC)
    uint256 public constant ENTRY_WINDOW = 1 hours; // entries open for the first hour
    uint256 public constant SETTLE_WINDOW = 24 hours; // after this, unsettled pots refund
    uint256 public constant BPS = 10_000;
    uint256 public constant STAKES_BPS = 9_000;     // 90% of each base price is fight stakes (paid to winners); the treasury gets the rest
    uint256 public constant EXTRA_POD_BPS = 1_000;  // each extra pod costs 10% more than the one before
    uint256 public constant MAX_WIN_BPS = 18_000;   // 3 wins = 6 stakes = 1.8x the base price
    uint256 public constant ROUNDS = 3;             // stakes per pod
    uint256 public constant MAX_TIER = 6;           // 1-3 PLS, 4-6 $BRAWL
    uint256 public constant VS_CUT_BPS = 1_000;     // Versus: 10% of both stakes to the treasury

    struct Pot {
        uint128 price;      // base amount per pod the pot holds (for $BRAWL: what arrived after the burn)
        uint128 total;      // paid in (base prices + extra-pod charges), as received
        uint32 entries;
        bool settled;
        uint128 charge;     // base price a player pays per pod (before any burn)
    }

    struct Offer {
        address maker;
        address taker;
        uint128 charge;     // stake each side pays
        uint128 makerIn;    // what arrived from the maker
        uint128 takerIn;    // what arrived from the taker
        uint64 joinedAt;
        uint8 tier;
        uint8 state;        // 1 open, 2 matched, 3 settled, 4 cancelled, 5 refunded
    }

    address public owner;
    address public operator;        // the game server's key: may only settle pots
    address public treasury;
    bool public entriesPaused;

    mapping(uint8 => uint128) public tierPrice;                 // tier 1..3, in wei
    mapping(bytes32 => Pot) public pots;                         // potId => pot
    mapping(bytes32 => mapping(bytes32 => address)) public entrantOf; // potId => entry ref => player
    mapping(bytes32 => mapping(address => uint256)) public paidBy;    // potId => player => PLS paid
    mapping(bytes32 => mapping(address => uint32)) public podsBy;     // potId => player => pods entered
    mapping(bytes32 => mapping(bytes32 => uint256)) public paidFor;   // potId => entry ref => PLS paid for that pod
    mapping(address => uint256) public credit;                   // claimable PLS
    mapping(address => uint256) public creditToken;              // claimable $BRAWL
    IERC20E public token;                                        // $BRAWL, set once
    mapping(bytes32 => Offer) public offers;                     // Versus offers by ref

    uint256 private locked = 1;

    event Entered(uint64 indexed start, uint8 indexed tier, bytes32 indexed ref, address player, uint256 amount);
    event Settled(uint64 indexed start, uint8 indexed tier, uint256 winnings, uint256 treasuryCut);
    event SatOut(uint64 indexed start, uint8 indexed tier, bytes32 indexed ref, address player, uint256 amount);
    event Refunded(uint64 indexed start, uint8 indexed tier, address indexed player, uint256 amount);
    event Claimed(address indexed to, uint256 amount);
    event TierPrice(uint8 indexed tier, uint128 price);
    event Roles(address operator, address treasury);
    event Paused(bool paused);
    event OwnerChanged(address owner);
    event TokenSet(address token);
    event ClaimedToken(address indexed to, uint256 amount);
    event VsOpened(bytes32 indexed ref, address indexed maker, uint8 tier, uint256 charge, uint256 received);
    event VsJoined(bytes32 indexed ref, address indexed taker, uint256 received);
    event VsSettled(bytes32 indexed ref, address indexed winner, uint256 won, uint256 treasuryCut);
    event VsCancelled(bytes32 indexed ref);
    event VsRefunded(bytes32 indexed ref);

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
    error NoToken();
    error BadOffer();
    error SelfMatch();

    modifier onlyOwner() { if (msg.sender != owner) revert NotOwner(); _; }
    modifier nonReentrant() { require(locked == 1, "reentrant"); locked = 2; _; locked = 1; }

    constructor(address operator_, address treasury_, uint128[3] memory prices) {
        owner = msg.sender;
        _setRoles(operator_, treasury_);
        for (uint8 t = 1; t <= 3; t++) { tierPrice[t] = prices[t - 1]; emit TierPrice(t, prices[t - 1]); }   // PLS tiers; $BRAWL tiers 4-6 are set with setTierPrice
        emit OwnerChanged(msg.sender);
    }

    // ---------- players ----------

    /// @notice Pay one entry into the tournament that started at `start` (unix seconds).
    /// @param ref a unique id the game picks for this entry (it links the payment to the pod).
    function enter(uint64 start, uint8 tier, bytes32 ref) external payable nonReentrant {
        if (entriesPaused) revert EntriesClosed();
        if (tier == 0 || tier > 3) revert BadTier();
        if (start % CYCLE != 0) revert BadStart();
        if (block.timestamp < start || block.timestamp >= start + ENTRY_WINDOW) revert EntriesClosed();
        bytes32 id = potId(start, tier);
        Pot storage p = pots[id];
        if (p.entries == 0) {
            uint128 price = tierPrice[tier];
            if (price == 0) revert BadTier();
            p.price = price; p.charge = price;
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

    /// @notice Pay one $BRAWL entry (tiers 4-6). Approve the escrow for the price first.
    function enterToken(uint64 start, uint8 tier, bytes32 ref) external nonReentrant {
        if (entriesPaused) revert EntriesClosed();
        if (address(token) == address(0)) revert NoToken();
        if (tier < 4 || tier > MAX_TIER) revert BadTier();
        if (start % CYCLE != 0) revert BadStart();
        if (block.timestamp < start || block.timestamp >= start + ENTRY_WINDOW) revert EntriesClosed();
        bytes32 id = potId(start, tier);
        if (ref == bytes32(0) || entrantOf[id][ref] != address(0)) revert RefUsed();
        Pot storage p = pots[id];
        uint128 charge = p.entries == 0 ? tierPrice[tier] : p.charge;
        if (charge == 0) revert BadTier();
        uint256 got = _pull(priceFor(charge, podsBy[id][msg.sender]));
        if (p.entries == 0) { p.charge = charge; p.price = uint128(got); }   // the first pod is always a base-price pod
        entrantOf[id][ref] = msg.sender;
        podsBy[id][msg.sender] += 1;
        paidBy[id][msg.sender] += got;
        paidFor[id][ref] = got;
        p.total += uint128(got);
        p.entries += 1;
        emit Entered(start, tier, ref, msg.sender, got);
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
        _credit(tier, msg.sender, amt);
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

    /// @notice Withdraw your $BRAWL winnings and refunds (the token burns 1% on the way out).
    function claimToken() external nonReentrant {
        uint256 amt = creditToken[msg.sender];
        if (amt == 0) revert NothingToClaim();
        creditToken[msg.sender] = 0;
        if (!token.transfer(msg.sender, amt)) revert TransferFailed();
        emit ClaimedToken(msg.sender, amt);
    }

    // ---------- Versus ----------

    /// @notice Open a Versus offer: pay the stake of `tier` (1-3 PLS as value, 4-6 $BRAWL after approving).
    function vsOpen(bytes32 ref, uint8 tier) external payable nonReentrant {
        if (entriesPaused) revert EntriesClosed();
        if (tier == 0 || tier > MAX_TIER) revert BadTier();
        if (ref == bytes32(0) || offers[ref].state != 0) revert RefUsed();
        uint128 charge = tierPrice[tier];
        if (charge == 0) revert BadTier();
        uint256 got = _take(tier, charge);
        offers[ref] = Offer(msg.sender, address(0), charge, uint128(got), 0, 0, tier, 1);
        emit VsOpened(ref, msg.sender, tier, charge, got);
    }

    /// @notice Take an open Versus offer by paying the same stake in the same currency.
    function vsJoin(bytes32 ref) external payable nonReentrant {
        if (entriesPaused) revert EntriesClosed();
        Offer storage o = offers[ref];
        if (o.state != 1) revert BadOffer();
        if (msg.sender == o.maker) revert SelfMatch();
        uint256 got = _take(o.tier, o.charge);
        o.taker = msg.sender; o.takerIn = uint128(got); o.joinedAt = uint64(block.timestamp); o.state = 2;
        emit VsJoined(ref, msg.sender, got);
    }

    /// @notice The maker cancels an offer nobody has joined: full refund (as received).
    function vsCancel(bytes32 ref) external nonReentrant {
        Offer storage o = offers[ref];
        if (o.state != 1 || msg.sender != o.maker) revert BadOffer();
        o.state = 4;
        _credit(o.tier, o.maker, o.makerIn);
        emit VsCancelled(ref);
    }

    /// @notice Operator: the winner gets 90% of both stakes, the treasury 10%. Within 24 hours of the match.
    function vsSettle(bytes32 ref, address winner) external nonReentrant {
        if (msg.sender != operator) revert NotOperator();
        Offer storage o = offers[ref];
        if (o.state != 2) revert BadOffer();
        if (winner != o.maker && winner != o.taker) revert BadOffer();
        if (block.timestamp >= uint256(o.joinedAt) + SETTLE_WINDOW) revert TooLate();
        o.state = 3;
        uint256 pot = uint256(o.makerIn) + o.takerIn;
        uint256 cut = pot * VS_CUT_BPS / BPS;
        _credit(o.tier, winner, pot - cut);
        _credit(o.tier, treasury, cut);
        emit VsSettled(ref, winner, pot - cut, cut);
    }

    /// @notice A matched fight not settled within 24 hours: both players get their stake back. Anyone can call it.
    function vsRefund(bytes32 ref) external nonReentrant {
        Offer storage o = offers[ref];
        if (o.state != 2) revert BadOffer();
        if (block.timestamp < uint256(o.joinedAt) + SETTLE_WINDOW) revert TooEarly();
        o.state = 5;
        _credit(o.tier, o.maker, o.makerIn);
        _credit(o.tier, o.taker, o.takerIn);
        emit VsRefunded(ref);
    }

    // ---------- money in and out ----------
    function _isToken(uint8 tier) private pure returns (bool) { return tier > 3; }
    function _credit(uint8 tier, address who, uint256 amt) private { if (_isToken(tier)) creditToken[who] += amt; else credit[who] += amt; }
    // Takes exactly `charge` from the caller in the tier's currency; returns what arrived.
    function _take(uint8 tier, uint256 charge) private returns (uint256) {
        if (_isToken(tier)) { if (msg.value != 0) revert WrongAmount(); if (address(token) == address(0)) revert NoToken(); return _pull(charge); }
        if (msg.value != charge) revert WrongAmount();
        return msg.value;
    }
    function _pull(uint256 amount) private returns (uint256 got) {
        uint256 before = token.balanceOf(address(this));
        if (!token.transferFrom(msg.sender, address(this), amount)) revert TransferFailed();
        got = token.balanceOf(address(this)) - before;
        if (got == 0) revert WrongAmount();
    }

    // Pods that sat out (no opponent, or never registered as a pod) get back exactly what was paid for them.
    function _refundOut(bytes32 id, uint64 start, uint8 tier, bytes32[] calldata out) private returns (uint256 outPaid) {
        for (uint256 i = 0; i < out.length; i++) {
            address who = entrantOf[id][out[i]];
            if (who == address(0) || (i > 0 && out[i] <= out[i - 1])) revert BadRanking();   // known, sorted, no repeats
            uint256 a = paidFor[id][out[i]];
            _credit(tier, who, a);
            outPaid += a;
            emit SatOut(start, tier, out[i], who, a);
        }
    }

    // Credits each played entry's winnings: known entries, at most `cap` each, `refs` sorted (so no
    // repeats) and none of them a pod that sat out (both lists are sorted, so one pass checks this).
    function _payWinners(bytes32 id, uint8 tier, uint256 cap, bytes32[] calldata refs, uint256[] calldata amounts, bytes32[] calldata out) private returns (uint256 paid) {
        uint256 k;
        for (uint256 i = 0; i < refs.length; i++) {
            address who = entrantOf[id][refs[i]];
            if (who == address(0) || amounts[i] > cap || (i > 0 && refs[i] <= refs[i - 1])) revert BadRanking();
            while (k < out.length && out[k] < refs[i]) k++;
            if (k < out.length && out[k] == refs[i]) revert BadRanking();
            _credit(tier, who, amounts[i]);
            paid += amounts[i];
        }
    }

    // ---------- game server ----------

    /// @notice Pay out a pot. `refs` and `amounts` give each played entry's fight winnings, with
    /// `refs` in ascending order (entries that won nothing can be left out). The amounts must add
    /// up to 90% of the played pods' base price, less rounding. `out` (ascending) lists the pods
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
        uint256 paid = _payWinners(id, tier, uint256(p.price) * MAX_WIN_BPS / BPS, refs, amounts, out);
        _houseShares(start, tier, uint256(p.price) * (uint256(p.entries) - out.length), uint256(p.entries) - out.length, uint256(p.total) - outPaid, paid);
    }

    // Checks the winnings against 90% of the played pods' base price and credits the treasury's share.
    // `kept` is what the pot holds after the sat-out refunds.
    function _houseShares(uint64 start, uint8 tier, uint256 base, uint256 played, uint256 kept, uint256 paid) private {
        uint256 stakes = base * STAKES_BPS / BPS;
        // A stake may not be a whole number of wei: allow up to 1 wei short per stake.
        if (paid > stakes || stakes - paid > played * ROUNDS) revert BadRanking();
        uint256 treasuryCut = kept - paid;   // 10% + extra-pod charges + rounding
        _credit(tier, treasury, treasuryCut);
        emit Settled(start, tier, paid, treasuryCut);
    }

    // ---------- owner (no access to pots) ----------

    function setTierPrice(uint8 tier, uint128 price) external onlyOwner {
        if (tier == 0 || tier > MAX_TIER) revert BadTier();
        tierPrice[tier] = price; // pots already open keep the price they started with
        emit TierPrice(tier, price);
    }
    function setRoles(address operator_, address treasury_) external onlyOwner { _setRoles(operator_, treasury_); }
    /// @notice Sets the $BRAWL token once. It can never be changed afterwards.
    function setToken(address token_) external onlyOwner {
        if (address(token) != address(0)) revert NoToken();
        if (token_ == address(0)) revert ZeroAddress();
        token = IERC20E(token_); emit TokenSet(token_);
    }
    function pauseEntries(bool paused) external onlyOwner { entriesPaused = paused; emit Paused(paused); }
    function transferOwnership(address to) external onlyOwner { if (to == address(0)) revert ZeroAddress(); owner = to; emit OwnerChanged(to); }

    // ---------- views ----------

    function potId(uint64 start, uint8 tier) public pure returns (bytes32) { return keccak256(abi.encode(start, tier)); }
    /// @notice Price of a player's next pod, given the base price and how many pods they already entered.
    function priceFor(uint256 base, uint32 podsAlready) public pure returns (uint256) { return base * (BPS + EXTRA_POD_BPS * podsAlready) / BPS; }
    /// @notice What `player` pays for their next pod in this tournament and tier.
    function nextPrice(uint64 start, uint8 tier, address player) external view returns (uint256) {
        bytes32 id = potId(start, tier);
        uint256 base = pots[id].entries == 0 ? tierPrice[tier] : pots[id].charge;
        return priceFor(base, podsBy[id][player]);
    }
    function potOf(uint64 start, uint8 tier) external view returns (Pot memory) { return pots[potId(start, tier)]; }

    function _setRoles(address operator_, address treasury_) private {
        if (operator_ == address(0) || treasury_ == address(0)) revert ZeroAddress();
        operator = operator_; treasury = treasury_;
        emit Roles(operator_, treasury_);
    }

    receive() external payable { revert WrongAmount(); }
}
