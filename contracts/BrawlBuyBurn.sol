// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IBurnToken {
    function balanceOf(address who) external view returns (uint256);
    function burn(uint256 amount) external;
}
interface IEscrowClaim { function claim() external; }
interface IRouter {
    function swapExactETHForTokensSupportingFeeOnTransferTokens(uint amountOutMin, address[] calldata path, address to, uint deadline) external payable;
}

/// @title Brawl buy-and-burn: turns part of the game's PLS income into burned $BRAWL.
/// @notice Point the escrow's treasury payouts (or send any PLS) here. Each `buyAndBurn` splits the
/// PLS it holds: `burnBps` of it buys $BRAWL on PulseX and burns every token bought; the rest goes
/// to the treasury wallet. The split, treasury, token and router are fixed forever. Only the keeper
/// can trigger it (so each buy carries a minimum-output guard against price manipulation), and the
/// keeper can never take the PLS: it only ever goes to the pool or the treasury.
contract BrawlBuyBurn {
    IBurnToken public immutable token;
    IRouter public immutable router;
    address public immutable wpls;
    address public immutable treasury;
    uint16 public immutable burnBps;
    address public keeper;
    uint256 public totalBurned;
    uint256 public totalPlsSpent;

    event BoughtAndBurned(uint256 plsSpent, uint256 burned, uint256 plsToTreasury);
    event Keeper(address keeper);

    error NotKeeper(); error Zero(); error BadBps(); error Slippage(); error SendFailed();

    constructor(address token_, address router_, address wpls_, address treasury_, uint16 burnBps_) {
        if (token_ == address(0) || router_ == address(0) || wpls_ == address(0) || treasury_ == address(0)) revert Zero();
        if (burnBps_ == 0 || burnBps_ > 10000) revert BadBps();
        token = IBurnToken(token_); router = IRouter(router_); wpls = wpls_; treasury = treasury_; burnBps = burnBps_; keeper = msg.sender;
        emit Keeper(msg.sender);
    }

    receive() external payable {}

    function setKeeper(address k) external { if (msg.sender != keeper) revert NotKeeper(); if (k == address(0)) revert Zero(); keeper = k; emit Keeper(k); }

    /// Collects this contract's share credited in the Brawl escrow (the escrow pays by "claim").
    function pullFromEscrow(address escrow) external { if (msg.sender != keeper) revert NotKeeper(); IEscrowClaim(escrow).claim(); }

    /// Buys and burns with `burnBps` of the PLS held; the rest goes to the treasury.
    /// `minBurn` is the least $BRAWL the buy must burn, or the whole call fails.
    function buyAndBurn(uint256 minBurn) external {
        if (msg.sender != keeper) revert NotKeeper();
        uint256 bal = address(this).balance;
        if (bal == 0) revert Zero();
        uint256 spend = bal * burnBps / 10000;
        uint256 keep = bal - spend;
        uint256 got;
        if (spend > 0) {
            address[] memory path = new address[](2); path[0] = wpls; path[1] = address(token);
            uint256 before = token.balanceOf(address(this));
            router.swapExactETHForTokensSupportingFeeOnTransferTokens{value: spend}(0, path, address(this), block.timestamp);
            got = token.balanceOf(address(this)) - before;
            if (got < minBurn) revert Slippage();
            token.burn(token.balanceOf(address(this)));
            totalBurned += got; totalPlsSpent += spend;
        }
        if (keep > 0) { (bool ok, ) = treasury.call{value: keep}(""); if (!ok) revert SendFailed(); }
        emit BoughtAndBurned(spend, got, keep);
    }
}
