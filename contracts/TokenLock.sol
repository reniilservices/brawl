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
contract TokenLock {
    address public immutable token;
    address public immutable beneficiary;
    uint256 public immutable releaseTime;

    error TooEarly();
    error Empty();

    constructor(address token_, address beneficiary_, uint256 releaseTime_) {
        require(token_ != address(0) && beneficiary_ != address(0), "zero address");
        require(releaseTime_ > block.timestamp, "release in the past");
        token = token_;
        beneficiary = beneficiary_;
        releaseTime = releaseTime_;
    }

    function release() external {
        if (block.timestamp < releaseTime) revert TooEarly();
        uint256 amount = IERC20Lock(token).balanceOf(address(this));
        if (amount == 0) revert Empty();
        require(IERC20Lock(token).transfer(beneficiary, amount), "transfer failed");
    }
}
