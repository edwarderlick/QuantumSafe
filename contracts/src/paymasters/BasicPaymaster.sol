// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IPaymaster.sol";
import "../interfaces/IEntryPoint.sol";
import "../interfaces/UserOperation.sol";

/**
 * @title BasicPaymaster
 * @notice Standard ERC-4337 Gas Sponsorship Paymaster for QuantumSafe Wallet.
 * Enables zero-gas UX for end-users on QMS Testnet by subsidizing transaction fees.
 */
contract BasicPaymaster is IPaymaster {
    IEntryPoint public immutable entryPoint;
    address public owner;

    // Controls whether all accounts are sponsored (recommended for Testnet)
    bool public sponsorAll;

    // Optional whitelist / blacklist mappings
    mapping(address => bool) public sponsoredAccounts;
    mapping(address => bool) public blacklistedAccounts;

    event GasSponsored(address indexed sender, uint256 actualGasCost);
    event PaymasterDeposit(uint256 amount, uint256 newBalance);
    event PaymasterWithdraw(address indexed to, uint256 amount);
    event SponsorAllToggled(bool enabled);

    modifier onlyOwner() {
        require(msg.sender == owner, "BasicPaymaster: only owner");
        _;
    }

    modifier onlyEntryPoint() {
        require(msg.sender == address(entryPoint), "BasicPaymaster: only EntryPoint");
        _;
    }

    constructor(IEntryPoint _entryPoint, address _owner) {
        require(address(_entryPoint) != address(0), "BasicPaymaster: invalid entryPoint");
        require(_owner != address(0), "BasicPaymaster: invalid owner");
        entryPoint = _entryPoint;
        owner = _owner;
        sponsorAll = true; // Auto-sponsor all accounts on testnet
    }

    /**
     * @notice Deposit funds into the EntryPoint to sponsor UserOperations.
     */
    function deposit() public payable {
        entryPoint.depositTo{value: msg.value}(address(this));
        emit PaymasterDeposit(msg.value, getDeposit());
    }

    /**
     * @notice Withdraw funds from the EntryPoint deposit.
     */
    function withdrawTo(address payable target, uint256 amount) external onlyOwner {
        entryPoint.withdrawTo(target, amount);
        emit PaymasterWithdraw(target, amount);
    }

    /**
     * @notice Returns the current paymaster deposit balance on EntryPoint.
     */
    function getDeposit() public view returns (uint256) {
        return entryPoint.balanceOf(address(this));
    }

    /**
     * @notice Toggle whether all accounts are sponsored without whitelist.
     */
    function setSponsorAll(bool _sponsorAll) external onlyOwner {
        sponsorAll = _sponsorAll;
        emit SponsorAllToggled(_sponsorAll);
    }

    /**
     * @notice Whitelist an account for gas sponsorship.
     */
    function setSponsoredAccount(address account, bool sponsored) external onlyOwner {
        sponsoredAccounts[account] = sponsored;
    }

    /**
     * @notice Blacklist an account from gas sponsorship.
     */
    function setBlacklistedAccount(address account, bool blacklisted) external onlyOwner {
        blacklistedAccounts[account] = blacklisted;
    }

    /**
     * @notice ERC-4337 Paymaster validation function.
     * Checks if paymaster is willing to pay for the userOp.
     */
    function validatePaymasterUserOp(
        UserOperation calldata userOp,
        bytes32 /* userOpHash */,
        uint256 maxCost
    ) external view override onlyEntryPoint returns (bytes memory context, uint256 validationData) {
        // Blacklist check
        if (blacklistedAccounts[userOp.sender]) {
            return ("", 1); // Reject
        }

        // Check if account is eligible for sponsorship
        if (!sponsorAll && !sponsoredAccounts[userOp.sender]) {
            return ("", 1); // Reject
        }

        // Ensure paymaster has sufficient deposit on EntryPoint
        uint256 currentDeposit = getDeposit();
        if (currentDeposit < maxCost) {
            return ("", 1); // Not enough deposit to cover maxCost
        }

        // Return sender address as context for postOp
        context = abi.encode(userOp.sender, maxCost);
        return (context, 0); // 0 = valid
    }

    /**
     * @notice ERC-4337 Post-operation handler.
     * Called after the UserOperation execution finishes.
     */
    function postOp(
        PostOpMode /* mode */,
        bytes calldata context,
        uint256 actualGasCost
    ) external override onlyEntryPoint {
        (address sender, ) = abi.decode(context, (address, uint256));
        emit GasSponsored(sender, actualGasCost);
    }

    receive() external payable {
        deposit();
    }
}
