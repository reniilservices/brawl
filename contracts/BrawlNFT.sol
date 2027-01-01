// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IStakePool { function onMint(uint256 id) external; function addBought(uint256[] calldata ids, uint256[] calldata weights) external; }
interface IRouterNFT {
    function swapExactETHForTokensSupportingFeeOnTransferTokens(uint amountOutMin, address[] calldata path, address to, uint deadline) external payable;
    function addLiquidityETH(address token, uint amountTokenDesired, uint amountTokenMin, uint amountETHMin, address to, uint deadline) external payable returns (uint, uint, uint);
}
interface IERC20N { function balanceOf(address) external view returns (uint256); function approve(address, uint256) external returns (bool); }
interface IERC721Receiver { function onERC721Received(address, address, uint256, bytes calldata) external returns (bytes4); }

/// @title Brawl Fighters: 369 limited-edition Brawl NFTs
/// @notice Minted on purchase, numbered 1 to 369, priced in three stages of 123 (fixed at deploy).
/// Every sale goes into $BRAWL on PulseX, in the same transaction:
///   - 50% buys $BRAWL straight into those NFTs' own stakes in BrawlStakePool, locked for good;
///   - 25% buys $BRAWL and, with the last 25%, is added to the $BRAWL/WPLS pool; the LP tokens are
///     burned (sent to 0x...dEaD), so that liquidity stays in the pool for good.
/// The minter sets the least $BRAWL the stakes must receive, so the buy can't be squeezed by
/// someone moving the price first. Nothing goes to the treasury or the owner.
/// Each NFT also earns its share of the 30% stake pool from the moment it is minted.
/// Until the art is published every NFT shows the same placeholder; once the owner sets the art
/// address and freezes it, it can't change again.
contract BrawlNFT {
    string public constant name = "Brawl Fighters";
    string public constant symbol = "BRAWLF";
    uint256 public constant MAX_SUPPLY = 369;
    uint256 public constant MAX_PER_TX = 10;

    uint256 public constant STAGE_SIZE = 123;   // 3 stages × 123 = 369
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    address public owner;
    address public immutable stakePool;
    address public immutable token;   // $BRAWL
    address public immutable router;  // PulseX router
    address public immutable wpls;
    uint256 public immutable price1;  // PLS (wei) for NFTs 1-123
    uint256 public immutable price2;  // 124-246
    uint256 public immutable price3;  // 247-369
    bool public saleOpen;
    uint256 public totalRaised;       // PLS taken in
    uint256 private locked = 1;
    uint256 public totalSupply;
    string public placeholderURI;    // shown for every NFT until the art is out
    string public baseURI;           // art metadata: baseURI + id + ".json"
    bool public metadataFrozen;

    mapping(uint256 => address) private _owners;
    mapping(address => uint256) private _balances;
    mapping(uint256 => address) public getApproved;
    mapping(address => mapping(address => bool)) public isApprovedForAll;

    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
    event Approval(address indexed owner, address indexed approved, uint256 indexed tokenId);
    event ApprovalForAll(address indexed owner, address indexed operator, bool approved);
    event OwnerChanged(address indexed newOwner);
    event SaleChanged(bool open);
    event Sold(address indexed buyer, uint256 firstId, uint256 qty, uint256 paid, uint256 stakeBought);
    event MetadataUpdate(uint256 _tokenId);              // EIP-4906
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);

    error NotOwner();
    error SaleClosed();
    error BadQuantity();
    error SoldOut();
    error WrongPayment();
    error Frozen();
    error NotAllowed();
    error NoToken();
    error BadReceiver();
    error Slippage();
    error NotRouter();

    modifier onlyOwner() { if (msg.sender != owner) revert NotOwner(); _; }

    constructor(address stakePool_, address token_, address router_, address wpls_, uint256[3] memory prices_, string memory placeholderURI_) {
        require(stakePool_ != address(0) && token_ != address(0) && router_ != address(0) && wpls_ != address(0), "zero address");
        require(prices_[0] > 0 && prices_[1] >= prices_[0] && prices_[2] >= prices_[1], "bad prices");
        owner = msg.sender;
        stakePool = stakePool_; token = token_; router = router_; wpls = wpls_;
        price1 = prices_[0]; price2 = prices_[1]; price3 = prices_[2];
        placeholderURI = placeholderURI_;
        IERC20N(token_).approve(router_, type(uint256).max);
    }

    // ---- sale ----
    /// @notice Price of NFT number `id` (its stage).
    function priceOf(uint256 id) public view returns (uint256) {
        if (id == 0 || id > MAX_SUPPLY) revert SoldOut();
        return id <= STAGE_SIZE ? price1 : id <= 2 * STAGE_SIZE ? price2 : price3;
    }
    /// @notice What the next `qty` NFTs cost together (they can span two stages).
    function quote(uint256 qty) public view returns (uint256 total) {
        if (qty == 0 || qty > MAX_PER_TX) revert BadQuantity();
        if (totalSupply + qty > MAX_SUPPLY) revert SoldOut();
        for (uint256 i = 1; i <= qty; i++) total += priceOf(totalSupply + i);
    }

    /// @notice Mint `qty` NFTs for exactly quote(qty). `minStake` is the least $BRAWL the NFTs'
    /// stakes must receive from the 50% buy, or the whole mint fails (the app quotes it less ~3%).
    function mint(uint256 qty, uint256 minStake) external payable {
        require(locked == 1, "busy"); locked = 2;
        if (!saleOpen) revert SaleClosed();
        uint256 cost = quote(qty);
        if (msg.value != cost) revert WrongPayment();
        uint256 first = totalSupply + 1;
        uint256[] memory ids = new uint256[](qty);
        uint256[] memory weights = new uint256[](qty);
        for (uint256 i; i < qty; i++) {
            uint256 id = totalSupply + 1;
            IStakePool(stakePool).onMint(id);      // starts this NFT's stream share before it counts
            _owners[id] = msg.sender;
            unchecked { _balances[msg.sender]++; totalSupply = id; }
            ids[i] = id; weights[i] = priceOf(id);
            emit Transfer(address(0), msg.sender, id);
        }
        totalRaised += cost;
        address[] memory path = new address[](2); path[0] = wpls; path[1] = token;
        // 50%: buy $BRAWL straight into the stake pool, for these NFTs
        uint256 half = cost / 2;
        uint256 before = IERC20N(token).balanceOf(stakePool);
        IRouterNFT(router).swapExactETHForTokensSupportingFeeOnTransferTokens{value: half}(0, path, stakePool, block.timestamp);
        uint256 stakeBought = IERC20N(token).balanceOf(stakePool) - before;
        if (stakeBought < minStake) revert Slippage();
        IStakePool(stakePool).addBought(ids, weights);
        // 25% buys $BRAWL here; it and the last 25% (plus any dust left from earlier sales) go into the pool
        uint256 quarter = (cost - half) / 2;
        IRouterNFT(router).swapExactETHForTokensSupportingFeeOnTransferTokens{value: quarter}(0, path, address(this), block.timestamp);
        IRouterNFT(router).addLiquidityETH{value: address(this).balance}(token, IERC20N(token).balanceOf(address(this)), 0, 0, DEAD, block.timestamp);
        emit Sold(msg.sender, first, qty, cost, stakeBought);
        locked = 1;
    }

    /// @notice The router returns unused PLS when adding liquidity; it is added with the next sale.
    receive() external payable { if (msg.sender != router) revert NotRouter(); }

    function setSale(bool open) external onlyOwner {
        saleOpen = open;
        emit SaleChanged(open);
    }

    // ---- art ----
    function setPlaceholder(string calldata uri) external onlyOwner {
        if (metadataFrozen) revert Frozen();
        placeholderURI = uri;
        emit BatchMetadataUpdate(1, MAX_SUPPLY);
    }
    function setBaseURI(string calldata uri) external onlyOwner {
        if (metadataFrozen) revert Frozen();
        baseURI = uri;
        emit BatchMetadataUpdate(1, MAX_SUPPLY);
    }
    /// @notice Locks the art address for good. Needs the art to be set first.
    function freezeMetadata() external onlyOwner {
        require(bytes(baseURI).length != 0, "set the art first");
        metadataFrozen = true;
    }
    function tokenURI(uint256 id) external view returns (string memory) {
        if (_owners[id] == address(0)) revert NoToken();
        if (bytes(baseURI).length == 0) return placeholderURI;
        return string(abi.encodePacked(baseURI, _str(id), ".json"));
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "zero address");
        owner = newOwner;
        emit OwnerChanged(newOwner);
    }

    // ---- ERC-721 ----
    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == 0x01ffc9a7 || id == 0x80ac58cd || id == 0x5b5e139f || id == 0x49064906;
    }
    function balanceOf(address a) external view returns (uint256) { require(a != address(0), "zero address"); return _balances[a]; }
    function ownerOf(uint256 id) public view returns (address o) { o = _owners[id]; if (o == address(0)) revert NoToken(); }

    function approve(address to, uint256 id) external {
        address o = ownerOf(id);
        if (msg.sender != o && !isApprovedForAll[o][msg.sender]) revert NotAllowed();
        getApproved[id] = to;
        emit Approval(o, to, id);
    }
    function setApprovalForAll(address op, bool ok) external {
        isApprovedForAll[msg.sender][op] = ok;
        emit ApprovalForAll(msg.sender, op, ok);
    }
    function transferFrom(address from, address to, uint256 id) public {
        address o = ownerOf(id);
        if (o != from) revert NotAllowed();
        if (to == address(0)) revert BadReceiver();
        if (msg.sender != o && getApproved[id] != msg.sender && !isApprovedForAll[o][msg.sender]) revert NotAllowed();
        delete getApproved[id];
        unchecked { _balances[from]--; _balances[to]++; }
        _owners[id] = to;
        emit Transfer(from, to, id);
    }
    function safeTransferFrom(address from, address to, uint256 id) external { safeTransferFrom(from, to, id, ""); }
    function safeTransferFrom(address from, address to, uint256 id, bytes memory data) public {
        transferFrom(from, to, id);
        if (to.code.length != 0 && IERC721Receiver(to).onERC721Received(msg.sender, from, id, data) != IERC721Receiver.onERC721Received.selector) revert BadReceiver();
    }

    function _str(uint256 v) private pure returns (string memory) {
        if (v == 0) return "0";
        uint256 len; for (uint256 t = v; t != 0; t /= 10) len++;
        bytes memory b = new bytes(len);
        for (; v != 0; v /= 10) b[--len] = bytes1(uint8(48 + v % 10));
        return string(b);
    }
}
