// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IStakePool { function onMint(uint256 id) external; }
interface IERC721Receiver { function onERC721Received(address, address, uint256, bytes calldata) external returns (bytes4); }

/// @title Brawl Fighters: 369 limited-edition Brawl NFTs
/// @notice Minted on purchase, numbered 1 to 369. Until the art is published every NFT
/// shows the same placeholder; once the owner sets the art address and freezes it, it can't
/// change again. Each NFT starts earning a $BRAWL stake in BrawlStakePool the moment it is minted.
/// Sale money goes straight to the treasury wallet; this contract never holds PLS.
contract BrawlNFT {
    string public constant name = "Brawl Fighters";
    string public constant symbol = "BRAWLF";
    uint256 public constant MAX_SUPPLY = 369;
    uint256 public constant MAX_PER_TX = 10;

    address public owner;
    address public immutable treasury;
    address public immutable stakePool;
    uint256 public price;            // PLS (wei) per NFT
    bool public saleOpen;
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
    event SaleChanged(bool open, uint256 price);
    event MetadataUpdate(uint256 _tokenId);              // EIP-4906
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);

    error NotOwner();
    error SaleClosed();
    error BadQuantity();
    error SoldOut();
    error WrongPayment();
    error PayoutFailed();
    error Frozen();
    error NotAllowed();
    error NoToken();
    error BadReceiver();

    modifier onlyOwner() { if (msg.sender != owner) revert NotOwner(); _; }

    constructor(address treasury_, address stakePool_, uint256 price_, string memory placeholderURI_) {
        require(treasury_ != address(0) && stakePool_ != address(0), "zero address");
        owner = msg.sender;
        treasury = treasury_;
        stakePool = stakePool_;
        price = price_;
        placeholderURI = placeholderURI_;
    }

    // ---- sale ----
    function mint(uint256 qty) external payable {
        if (!saleOpen) revert SaleClosed();
        if (qty == 0 || qty > MAX_PER_TX) revert BadQuantity();
        if (totalSupply + qty > MAX_SUPPLY) revert SoldOut();
        if (msg.value != price * qty) revert WrongPayment();
        for (uint256 i; i < qty; i++) {
            uint256 id = totalSupply + 1;
            IStakePool(stakePool).onMint(id);      // starts this NFT's stake before it counts
            _owners[id] = msg.sender;
            unchecked { _balances[msg.sender]++; totalSupply = id; }
            emit Transfer(address(0), msg.sender, id);
        }
        (bool ok, ) = treasury.call{value: msg.value}("");
        if (!ok) revert PayoutFailed();
    }

    function setSale(bool open, uint256 price_) external onlyOwner {
        saleOpen = open; price = price_;
        emit SaleChanged(open, price_);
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
