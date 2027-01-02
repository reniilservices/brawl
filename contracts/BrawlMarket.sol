// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface INFTM {
    function ownerOf(uint256 id) external view returns (address);
    function getApproved(uint256 id) external view returns (address);
    function isApprovedForAll(address owner, address operator) external view returns (bool);
    function transferFrom(address from, address to, uint256 id) external;
}
interface IERC20M {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title Brawl Fighters marketplace. No owner.
/// @notice Fixed-price listings for Brawl Fighters, priced in PLS or $BRAWL. The NFT never leaves the seller's
/// wallet until it sells: the seller approves this contract and lists; a buyer pays the exact listed price and
/// the NFT moves straight from seller to buyer. 5% of each sale goes to the Brawl treasury, 95% to the seller.
/// A listing stops working by itself if the NFT moves to another wallet or the approval is removed, and the
/// seller can cancel or change it any time. $BRAWL burns 1% on every transfer, so in $BRAWL sales the seller and
/// the treasury each receive 99% of their share. Nobody can change the fee or take anything from this contract:
/// it never holds NFTs or tokens.
contract BrawlMarket {
    INFTM public immutable nft;
    IERC20M public immutable brawl;
    address public immutable treasury;

    uint256 public constant FEE_BPS = 500;            // 5%
    uint256 public constant MAX_ID = 369;
    uint8 public constant PLS = 0;
    uint8 public constant BRAWL = 1;

    struct Listing { address seller; uint96 price; uint8 currency; }   // price in wei (18 decimals)
    mapping(uint256 => Listing) internal listings;

    uint256 public sales;
    uint256 public volumePls;
    uint256 public volumeBrawl;
    uint256 private locked = 1;

    event Listed(uint256 indexed id, address indexed seller, uint256 price, uint8 currency);
    event Cancelled(uint256 indexed id, address indexed seller);
    event Sold(uint256 indexed id, address indexed seller, address indexed buyer, uint256 price, uint8 currency, uint256 fee);

    error NotOwner(); error NotApproved(); error BadPrice(); error BadCurrency(); error BadId();
    error NotListed(); error Stale(); error WrongPrice(); error OwnPurchase(); error PayFailed(); error Reentry();

    constructor(address nft_, address brawl_, address treasury_) { nft = INFTM(nft_); brawl = IERC20M(brawl_); treasury = treasury_; }

    modifier nonReentrant() { if (locked != 1) revert Reentry(); locked = 2; _; locked = 1; }

    function _approved(address owner, uint256 id) internal view returns (bool) {
        return nft.isApprovedForAll(owner, address(this)) || nft.getApproved(id) == address(this);
    }

    /// @notice Lists fighter `id` (or changes its listing) at `price` wei of PLS (currency 0) or $BRAWL (currency 1).
    function list(uint256 id, uint256 price, uint8 currency) external {
        if (id == 0 || id > MAX_ID) revert BadId();
        if (price == 0 || price > type(uint96).max) revert BadPrice();
        if (currency > BRAWL) revert BadCurrency();
        if (nft.ownerOf(id) != msg.sender) revert NotOwner();
        if (!_approved(msg.sender, id)) revert NotApproved();
        listings[id] = Listing(msg.sender, uint96(price), currency);
        emit Listed(id, msg.sender, price, currency);
    }

    /// @notice Cancels a listing. The seller can always cancel; anyone can clear a listing that no longer works.
    function cancel(uint256 id) external {
        Listing memory l = listings[id];
        if (l.seller == address(0)) revert NotListed();
        if (msg.sender != l.seller && _valid(id, l)) revert NotOwner();
        delete listings[id];
        emit Cancelled(id, l.seller);
    }

    function _valid(uint256 id, Listing memory l) internal view returns (bool) {
        if (l.seller == address(0)) return false;
        try nft.ownerOf(id) returns (address o) { return o == l.seller && _approved(o, id); } catch { return false; }
    }

    /// @notice Buys fighter `id`. `price` and `currency` must match the listing, so a seller can't change it
    /// under you. For PLS send exactly `price`; for $BRAWL approve this contract for `price` first.
    function buy(uint256 id, uint256 price, uint8 currency) external payable nonReentrant {
        Listing memory l = listings[id];
        if (l.seller == address(0)) revert NotListed();
        if (l.price != price || l.currency != currency) revert WrongPrice();
        if (!_valid(id, l)) revert Stale();
        if (msg.sender == l.seller) revert OwnPurchase();
        delete listings[id];
        uint256 fee = price * FEE_BPS / 10_000;
        nft.transferFrom(l.seller, msg.sender, id);
        if (currency == PLS) {
            if (msg.value != price) revert WrongPrice();
            (bool a, ) = payable(l.seller).call{ value: price - fee }("");
            (bool b, ) = payable(treasury).call{ value: fee }("");
            if (!a || !b) revert PayFailed();
            volumePls += price;
        } else {
            if (msg.value != 0) revert WrongPrice();
            if (!brawl.transferFrom(msg.sender, l.seller, price - fee)) revert PayFailed();
            if (!brawl.transferFrom(msg.sender, treasury, fee)) revert PayFailed();
            volumeBrawl += price;
        }
        sales++;
        emit Sold(id, l.seller, msg.sender, price, currency, fee);
    }

    /// @notice The listing for `id` and whether it can be bought right now.
    function listingOf(uint256 id) external view returns (address seller, uint256 price, uint8 currency, bool valid) {
        Listing memory l = listings[id];
        return (l.seller, l.price, l.currency, _valid(id, l));
    }

    /// @notice Every fighter that can be bought right now, in one call: ids, sellers, prices and currencies.
    function activeListings() external view returns (uint256[] memory ids, address[] memory sellers, uint256[] memory prices, uint8[] memory currencies) {
        uint256 n;
        bool[] memory ok = new bool[](MAX_ID + 1);
        for (uint256 id = 1; id <= MAX_ID; id++) if (listings[id].seller != address(0) && _valid(id, listings[id])) { ok[id] = true; n++; }
        ids = new uint256[](n); sellers = new address[](n); prices = new uint256[](n); currencies = new uint8[](n);
        uint256 k;
        for (uint256 id = 1; id <= MAX_ID; id++) if (ok[id]) { Listing memory l = listings[id]; ids[k] = id; sellers[k] = l.seller; prices[k] = l.price; currencies[k] = l.currency; k++; }
    }
}
