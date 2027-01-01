// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IERC20Lock {
    function balanceOf(address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
}

/// @title Team allocation lock
/// @notice Holds the team's $BRAWL until `releaseTime`. After that anyone can call
/// release(), which sends everything to the beneficiary (the token's 1% burn applies).
/// Nobody can take the tokens out earlier, and the dates can't be changed.
/// The lock is deployed before the token (the token mints the team share straight into it), so the
/// deployer tells it the token's address once afterwards with setToken; it can never change again.
contract TokenLock {
    address public token;
    address public immutable deployer;
    address public immutable beneficiary;
    uint256 public immutable releaseTime;

    error TooEarly();
    error Empty();
    error TokenSet();
    error NotDeployer();

    constructor(address beneficiary_, uint256 releaseTime_) {
        require(beneficiary_ != address(0), "zero address");
        require(releaseTime_ > block.timestamp, "release in the past");
        deployer = msg.sender;
        beneficiary = beneficiary_;
        releaseTime = releaseTime_;
    }

    /// @notice Set once by the deployer, right after the token is created.
    function setToken(address token_) external {
        if (msg.sender != deployer) revert NotDeployer();
        if (token != address(0)) revert TokenSet();
        require(token_ != address(0), "zero address");
        token = token_;
    }

    function release() external {
        if (block.timestamp < releaseTime) revert TooEarly();
        if (token == address(0)) revert Empty();
        uint256 amount = IERC20Lock(token).balanceOf(address(this));
        if (amount == 0) revert Empty();
        require(IERC20Lock(token).transfer(beneficiary, amount), "transfer failed");
    }
}
