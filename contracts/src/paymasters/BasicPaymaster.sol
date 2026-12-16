// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IPaymaster.sol";
import "../interfaces/IEntryPoint.sol";
import "../interfaces/UserOperation.sol";
import "../factory/QuantumSafeAccountFactory.sol";

/**
 * @title BasicPaymaster
 * @notice Sponsors inner UserOp gas only for factory-made QuantumSafe accounts (or an allowlist).
 *         sponsorAll is off. Each op is capped so a huge maxFeePerGas cannot empty the deposit.
 */
contract BasicPaymaster is IPaymaster {
    IEntryPoint public immutable entryPoint;
    address public owner;
    QuantumSafeAccountFactory public factory;

    bool public sponsorAll;

    uint256 public maxOpCost;
    uint256 public maxSponsoredGas;

    mapping(address => bool) public sponsoredAccounts;
    mapping(address => bool) public blacklistedAccounts;

    event GasSponsored(address indexed sender, uint256 actualGasCost);
    event PaymasterDeposit(uint256 amount, uint256 newBalance);
    event PaymasterWithdraw(address indexed to, uint256 amount);
    event SponsorAllToggled(bool enabled);
    event FactoryUpdated(address indexed factory);
    event CapsUpdated(uint256 maxOpCost, uint256 maxSponsoredGas);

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
        maxOpCost = 0.005 ether;
        maxSponsoredGas = 1_200_000;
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
        sponsoredAccounts[account] = sponsored;
    }

    function setBlacklistedAccount(address account, bool blacklisted) external onlyOwner {
        blacklistedAccounts[account] = blacklisted;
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
        return factory.isAccount(sender);
    }

    function validatePaymasterUserOp(
        UserOperation calldata userOp,
        bytes32 /* userOpHash */,
        uint256 maxCost
    ) external view override onlyEntryPoint returns (bytes memory context, uint256 validationData) {
        if (!_isEligible(userOp.sender)) {
            return ("", 1);
        }

        uint256 gasLimit = userOp.callGasLimit + userOp.verificationGasLimit + userOp.preVerificationGas;
        if (gasLimit < userOp.callGasLimit || gasLimit > maxSponsoredGas) {
            return ("", 1);
        }
        if (maxCost > maxOpCost) {
            return ("", 1);
        }
        if (getDeposit() < maxCost) {
            return ("", 1);
        }

        context = abi.encode(userOp.sender, maxCost);
        return (context, 0);
    }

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
