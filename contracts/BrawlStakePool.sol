// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IERC20Pool { function balanceOf(address) external view returns (uint256); }
interface INFTCount { function totalSupply() external view returns (uint256); }

/// @title Brawl NFT stake pool
/// @notice Holds the $BRAWL set aside for Brawl NFTs and streams it, evenly over
/// STREAM, into the NFTs that exist. The stream starts with the first mint, so nothing
/// piles up before the sale; each NFT starts earning the moment it is minted.
/// An NFT's stake belongs to whoever holds the NFT, moves with it when it is sold,
/// and can't be withdrawn: this contract has no function that sends tokens out,
/// so the pool's tokens stay locked for good.
contract BrawlStakePool {
    uint256 public constant STREAM = 1095 days; // 3 years
    uint256 private constant P = 1e12;          // precision for the per-NFT amount

    address public immutable deployer;
    address public token;
    address public nft;
    uint256 public start;        // time of the first mint (0 until then)
    bool public ready;
    uint256 public total;        // tokens the pool held when it started

    uint256 public accPerNft;    // streamed per NFT so far, times P
    uint256 public assigned;     // streamed amount already shared out
    mapping(uint256 => uint256) public accAtMint;
    mapping(uint256 => bool) public isMinted;

    event Ready(address token, address nft, uint256 total);
    event Started(uint256 start);

    error NotDeployer();
    error AlreadyStarted();
    error NotNFT();

    constructor() { deployer = msg.sender; }

    /// @notice One-time setup once the token (which sent this pool its share) and the NFT exist.
    function startStream(address token_, address nft_) external {
        if (msg.sender != deployer) revert NotDeployer();
        if (ready) revert AlreadyStarted();
        require(token_ != address(0) && nft_ != address(0), "zero address");
        token = token_;
        nft = nft_;
        total = IERC20Pool(token_).balanceOf(address(this));
        require(total > 0, "pool is empty");
        ready = true;
        emit Ready(token_, nft_, total);
    }

    /// @notice Total streamed so far.
    function streamed() public view returns (uint256) {
        if (start == 0) return 0;
        uint256 t = block.timestamp - start;
        return t >= STREAM ? total : total * t / STREAM;
    }

    function _acc() private view returns (uint256 acc, uint256 shared) {
        acc = accPerNft; shared = assigned;
        uint256 n = INFTCount(nft).totalSupply();
        uint256 s = streamed();
        if (n != 0 && s > shared) { acc += (s - shared) * P / n; shared = s; }
    }

    /// @notice Called by the NFT contract just before it mints `id`.
    function onMint(uint256 id) external {
        if (msg.sender != nft) revert NotNFT();
        if (start == 0) { start = block.timestamp; emit Started(start); }
        (accPerNft, assigned) = _acc();
        accAtMint[id] = accPerNft;
        isMinted[id] = true;
    }

    /// @notice The $BRAWL stake held by NFT `id` right now.
    function stakeOf(uint256 id) external view returns (uint256) {
        if (!isMinted[id]) return 0;
        (uint256 acc, ) = _acc();
        return (acc - accAtMint[id]) / P;
    }
}
