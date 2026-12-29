// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IPaymaster.sol";
import "../interfaces/IEntryPoint.sol";
import "../interfaces/UserOperation.sol";
import "../factory/QuantumSafeAccountFactory.sol";

/**
 * @title BasicPaymaster
 * @notice Sponsors inner UserOp gas for an allowlist (and optionally factory-made accounts).
 *         sponsorAll and sponsorFactoryAccounts are off by default.
 *         Each op and each account are capped so a huge fee or many ops cannot empty the deposit.
 */
contract BasicPaymaster is IPaymaster {
    IEntryPoint public immutable entryPoint;
    address public owner;
    QuantumSafeAccountFactory public factory;

    bool public sponsorAll;
    bool public sponsorFactoryAccounts;

    uint256 public maxOpCost;
    uint256 public maxSponsoredGas;
    uint256 public maxCostPerAccount;
    uint256 public maxOpsPerAccount;

    mapping(address => bool) public sponsoredAccounts;
    mapping(address => bool) public blacklistedAccounts;
    mapping(address => uint256) public accountSpent;
    mapping(address => uint256) public accountOps;

    event SponsorshipUpdated(address indexed account, bool sponsored);
    event BlacklistUpdated(address indexed account, bool blacklisted);
    event SponsorshipBudgetConsumed(address indexed sender, uint256 reservedCost);
    event GasSponsored(address indexed sender, uint256 actualGasCost);
    event PaymasterDeposit(uint256 amount, uint256 newBalance);
    event PaymasterWithdraw(address indexed to, uint256 amount);
    event SponsorAllToggled(bool enabled);
    event SponsorFactoryAccountsToggled(bool enabled);
    event FactoryUpdated(address indexed factory);
    event CapsUpdated(uint256 maxOpCost, uint256 maxSponsoredGas);
    event AccountLimitsUpdated(uint256 maxCostPerAccount, uint256 maxOpsPerAccount);

    modifier onlyOwner() {
        require(msg.sender == owner, "BasicPaymaster: only owner");
        _;
    }

    modifier onlyEntryPoint() {
        require(msg.sender == address(entryPoint), "BasicPaymaster: only EntryPoint");
        _;
    }

    constructor(IEntryPoint _entryPoint, address _owner, QuantumSafeAccountFactory _factory) {
        require(address(_entryPoint) != address(0), "BasicPaymaster: invalid entryPoint");
        require(_owner != address(0), "BasicPaymaster: invalid owner");
        require(address(_factory) != address(0), "BasicPaymaster: invalid factory");
        entryPoint = _entryPoint;
        owner = _owner;
        factory = _factory;
        sponsorAll = false;
        sponsorFactoryAccounts = false;
        maxOpCost = 0.001 ether;
        maxSponsoredGas = 10_000_000;
        maxCostPerAccount = 0.002 ether;
        maxOpsPerAccount = 10;
    }

    function deposit() public payable {
        entryPoint.depositTo{value: msg.value}(address(this));
        emit PaymasterDeposit(msg.value, getDeposit());
    }

    function withdrawTo(address payable target, uint256 amount) external onlyOwner {
        entryPoint.withdrawTo(target, amount);
        emit PaymasterWithdraw(target, amount);
    }

    function getDeposit() public view returns (uint256) {
        return entryPoint.balanceOf(address(this));
    }

    function setSponsorAll(bool _sponsorAll) external onlyOwner {
        sponsorAll = _sponsorAll;
        emit SponsorAllToggled(_sponsorAll);
    }

    function setSponsorFactoryAccounts(bool enabled) external onlyOwner {
        sponsorFactoryAccounts = enabled;
        emit SponsorFactoryAccountsToggled(enabled);
    }

    function setAccountLimits(uint256 _maxCostPerAccount, uint256 _maxOpsPerAccount) external onlyOwner {
        require(_maxCostPerAccount > 0 && _maxOpsPerAccount > 0, "BasicPaymaster: invalid account limits");
        maxCostPerAccount = _maxCostPerAccount;
        maxOpsPerAccount = _maxOpsPerAccount;
        emit AccountLimitsUpdated(_maxCostPerAccount, _maxOpsPerAccount);
    }

    function setFactory(QuantumSafeAccountFactory _factory) external onlyOwner {
        require(address(_factory) != address(0), "BasicPaymaster: invalid factory");
        factory = _factory;
        emit FactoryUpdated(address(_factory));
    }

    function setCaps(uint256 _maxOpCost, uint256 _maxSponsoredGas) external onlyOwner {
        require(_maxOpCost > 0 && _maxSponsoredGas > 0, "BasicPaymaster: invalid caps");
        maxOpCost = _maxOpCost;
        maxSponsoredGas = _maxSponsoredGas;
        emit CapsUpdated(_maxOpCost, _maxSponsoredGas);
    }

    function setSponsoredAccount(address account, bool sponsored) external onlyOwner {
        require(account != address(0), "BasicPaymaster: zero account");
        sponsoredAccounts[account] = sponsored;
        emit SponsorshipUpdated(account, sponsored);
    }

    function setSponsoredAccounts(address[] calldata accounts, bool sponsored) external onlyOwner {
        for (uint256 i = 0; i < accounts.length; i++) {
            require(accounts[i] != address(0), "BasicPaymaster: zero account");
            sponsoredAccounts[accounts[i]] = sponsored;
            emit SponsorshipUpdated(accounts[i], sponsored);
        }
    }

    function setBlacklistedAccount(address account, bool blacklisted) external onlyOwner {
        require(account != address(0), "BasicPaymaster: zero account");
        blacklistedAccounts[account] = blacklisted;
        emit BlacklistUpdated(account, blacklisted);
    }

    function _isEligible(address sender) internal view returns (bool) {
        if (blacklistedAccounts[sender]) {
            return false;
        }
        if (sponsorAll) {
            return true;
        }
        if (sponsoredAccounts[sender]) {
            return true;
        }
        return sponsorFactoryAccounts && factory.isAccount(sender);
    }

    function validatePaymasterUserOp(
        UserOperation calldata userOp,
        bytes32,
        /* userOpHash */
        uint256 maxCost
    )
        external
        view
        override
        onlyEntryPoint
        returns (bytes memory context, uint256 validationData)
    {
        if (!_isEligible(userOp.sender)) {
            return ("", 1);
        }

        if ((userOp.callGasLimit | userOp.verificationGasLimit | userOp.preVerificationGas) > type(uint120).max) {
            return ("", 1);
        }
        uint256 gasLimit = userOp.callGasLimit + 3 * userOp.verificationGasLimit + userOp.preVerificationGas;
        if (gasLimit < userOp.callGasLimit || gasLimit > maxSponsoredGas) {
            return ("", 1);
        }
        if (maxCost > maxOpCost) {
            return ("", 1);
        }
        if (accountOps[userOp.sender] >= maxOpsPerAccount) {
            return ("", 1);
        }
        uint256 spent = accountSpent[userOp.sender];
        if (spent > maxCostPerAccount || maxCost > maxCostPerAccount - spent) {
            return ("", 1);
        }
        if (getDeposit() < maxCost) {
            return ("", 1);
        }

        context = abi.encode(userOp.sender, maxCost);
        return (context, 0);
    }

    function postOp(
        PostOpMode,
        /* mode */
        bytes calldata context,
        uint256 actualGasCost
    )
        external
        override
        onlyEntryPoint
    {
        (address sender, uint256 reservedCost) = abi.decode(context, (address, uint256));
        require(actualGasCost <= reservedCost, "BasicPaymaster: cost exceeds reservation");
        accountOps[sender] += 1;
        // Conservative lifetime policy: reserve the full agreed prefund, including postOp.
        // EntryPoint refunds unused deposit; this policy counter is NOT an expense ledger.
        accountSpent[sender] += reservedCost;
        emit SponsorshipBudgetConsumed(sender, reservedCost);
        emit GasSponsored(sender, actualGasCost);
    }

    receive() external payable {
        deposit();
    }
}
