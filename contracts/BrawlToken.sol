// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title $BRAWL, the Brawl game token on PulseChain
/// @notice Fixed supply, created once at deployment and split between the launch pool,
/// the Brawl NFT stake pool, the treasury and the team lock. No owner, no admin, no
/// minting after deployment, no blacklist, no way to pause.
/// Every transfer burns 1% of the amount sent: the receiver gets 99% and the total
/// supply shrinks. That includes PulseX buys and sells, wallet-to-wallet sends and payouts.
/// Selling on PulseX needs the router's "SupportingFeeOnTransferTokens" functions.
contract BrawlToken {
    string public constant name = "Brawl";
    string public constant symbol = "BRAWL";
    uint8 public constant decimals = 18;
    uint256 public constant BURN_BPS = 100; // 1%

    uint256 public totalSupply;
    uint256 public totalBurned;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    error BadSplit();
    error ZeroAddress();
    error Balance();
    error Allowance();

    /// @param to who receives the starting supply, @param amounts how much each gets (no burn on creation)
    constructor(address[] memory to, uint256[] memory amounts) {
        if (to.length != amounts.length || to.length == 0) revert BadSplit();
        for (uint256 i; i < to.length; i++) {
            if (to[i] == address(0)) revert ZeroAddress();
            balanceOf[to[i]] += amounts[i];
            totalSupply += amounts[i];
            emit Transfer(address(0), to[i], amounts[i]);
        }
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _move(msg.sender, to, amount);
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 a = allowance[from][msg.sender];
        if (a != type(uint256).max) {
            if (a < amount) revert Allowance();
            unchecked { allowance[from][msg.sender] = a - amount; }
        }
        _move(from, to, amount);
        return true;
    }

    /// @notice Burn your own tokens.
    function burn(uint256 amount) external {
        uint256 b = balanceOf[msg.sender];
        if (b < amount) revert Balance();
        unchecked { balanceOf[msg.sender] = b - amount; totalSupply -= amount; totalBurned += amount; }
        emit Transfer(msg.sender, address(0), amount);
    }

    function _move(address from, address to, uint256 amount) private {
        if (to == address(0)) revert ZeroAddress();
        uint256 b = balanceOf[from];
        if (b < amount) revert Balance();
        uint256 burned = amount * BURN_BPS / 10_000;
        unchecked {
            balanceOf[from] = b - amount;
            balanceOf[to] += amount - burned;
            totalSupply -= burned;
            totalBurned += burned;
        }
        emit Transfer(from, to, amount - burned);
        if (burned != 0) emit Transfer(from, address(0), burned);
    }
}
