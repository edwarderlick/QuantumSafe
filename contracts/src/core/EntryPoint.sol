// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IEntryPoint.sol";
import "../interfaces/IAccount.sol";
import "../interfaces/IPaymaster.sol";
import "../interfaces/UserOperation.sol";
import "./SenderCreator.sol";

/**
 * @title EntryPoint
 * @notice ERC-4337 EntryPoint for QuantumSafe.
 *
 * Security notes (findings 1 and 4):
 * - Account creation runs through SenderCreator, so factory/initCode calls
 *   never have the EntryPoint as msg.sender.
 * - The created address must equal userOp.sender. An existing contract at
 *   sender is not enough.
 * - Gas is charged at min(maxFeePerGas, block.basefee + maxPriorityFeePerGas).
 * - After validateUserOp, the paying deposit is checked again.
 * - An account that does not actually prefund is rejected.
 */
contract EntryPoint is IEntryPoint {
    using UserOperationLib for UserOperation;

    mapping(address => uint256) public deposits;
    mapping(address => mapping(uint192 => uint64)) internal _nonces;

    SenderCreator public immutable senderCreator;

    uint256 private _locked = 1;

    modifier nonReentrant() {
        require(_locked == 1, "EntryPoint: reentrant");
        _locked = 2;
        _;
        _locked = 1;
    }

    constructor() {
        senderCreator = new SenderCreator();
    }

    receive() external payable {
        depositTo(msg.sender);
    }

    function depositTo(address account) public payable override {
        deposits[account] += msg.value;
        emit Deposited(account, deposits[account]);
    }

    function withdrawTo(address payable withdrawAddress, uint256 withdrawAmount) external override nonReentrant {
        require(deposits[msg.sender] >= withdrawAmount, "EntryPoint: insufficient deposit");
        deposits[msg.sender] -= withdrawAmount;
        (bool success, ) = withdrawAddress.call{value: withdrawAmount}("");
        require(success, "EntryPoint: withdrawal failed");
        emit Withdrawn(msg.sender, withdrawAddress, withdrawAmount);
    }

    function balanceOf(address account) external view override returns (uint256) {
        return deposits[account];
    }

    function getNonce(address sender, uint192 key) public view override returns (uint256) {
        return (uint256(key) << 64) | _nonces[sender][key];
    }

    function _useNonce(address sender, uint256 nonce) internal returns (bool) {
        uint192 key = uint192(nonce >> 64);
        uint64 seq = uint64(nonce);
        if (_nonces[sender][key] != seq) {
            return false;
        }
        _nonces[sender][key]++;
        return true;
    }

    function getUserOpHash(UserOperation calldata userOp) public view override returns (bytes32) {
        return userOp.hash(address(this), block.chainid);
    }

    /// @dev Charge at most the network price, never a huge maxFeePerGas by itself.
    function _gasPrice(UserOperation calldata userOp) internal view returns (uint256) {
        uint256 maxFee = userOp.maxFeePerGas;
        uint256 maxPriority = userOp.maxPriorityFeePerGas;
        if (maxFee == 0) {
            return 0;
        }
        uint256 cap;
        if (maxPriority > type(uint256).max - block.basefee) {
            cap = type(uint256).max;
        } else {
            cap = block.basefee + maxPriority;
        }
        return maxFee < cap ? maxFee : cap;
    }

    function _mulGas(uint256 gasLimit, uint256 gasPrice) internal pure returns (uint256) {
        if (gasLimit == 0 || gasPrice == 0) {
            return 0;
        }
        require(gasLimit <= type(uint256).max / gasPrice, "EntryPoint: gas cost overflow");
        return gasLimit * gasPrice;
    }

    function handleOps(UserOperation[] calldata ops, address payable beneficiary) external override nonReentrant {
        uint256 opslen = ops.length;
        require(opslen > 0, "EntryPoint: empty ops array");

        for (uint256 i = 0; i < opslen; i++) {
            _handleOp(ops[i], beneficiary);
        }
    }

    function _handleOp(UserOperation calldata userOp, address payable beneficiary) internal {
        uint256 preGas = gasleft();
        bytes32 opHash = getUserOpHash(userOp);

        require(_useNonce(userOp.sender, userOp.nonce), "EntryPoint: invalid nonce");

        if (userOp.initCode.length > 0) {
            _initAccount(userOp.sender, userOp.initCode);
        }

        uint256 gasPrice = _gasPrice(userOp);
        uint256 gasLimit = userOp.callGasLimit + userOp.verificationGasLimit + userOp.preVerificationGas;
        require(gasLimit >= userOp.callGasLimit, "EntryPoint: gas limit overflow");
        uint256 maxCost = _mulGas(gasLimit, gasPrice);

        address paymaster;
        bytes memory paymasterContext;

        if (userOp.paymasterAndData.length >= 20) {
            paymaster = address(bytes20(userOp.paymasterAndData[0:20]));
            require(deposits[paymaster] >= maxCost, "EntryPoint: paymaster deposit too low");

            uint256 pmValidationData;
            (paymasterContext, pmValidationData) = IPaymaster(paymaster).validatePaymasterUserOp(
                userOp,
                opHash,
                maxCost
            );
            require(pmValidationData == 0, "EntryPoint: paymaster validation failed");
            require(deposits[paymaster] >= maxCost, "EntryPoint: paymaster deposit too low");

            uint256 acctValidationData = IAccount(userOp.sender).validateUserOp(userOp, opHash, 0);
            require(acctValidationData == 0, "EntryPoint: account validation failed");
        } else {
            uint256 depositBefore = deposits[userOp.sender];
            uint256 missingFunds = depositBefore >= maxCost ? 0 : maxCost - depositBefore;

            uint256 acctValidationData = IAccount(userOp.sender).validateUserOp(
                userOp,
                opHash,
                missingFunds
            );
            require(acctValidationData == 0, "EntryPoint: account signature validation failed");
            // The account must actually have paid. missingFunds arithmetic is not a substitute.
            require(deposits[userOp.sender] >= maxCost, "EntryPoint: insufficient deposit");
        }

        bool success = false;
        if (userOp.callData.length > 0) {
            (success, ) = userOp.sender.call{gas: userOp.callGasLimit}(userOp.callData);
        }

        uint256 gasUsed = preGas - gasleft() + userOp.preVerificationGas;
        uint256 actualGasCost = _mulGas(gasUsed, gasPrice);
        if (actualGasCost > maxCost) {
            actualGasCost = maxCost;
        }

        address payer = paymaster != address(0) ? paymaster : userOp.sender;
        require(deposits[payer] >= actualGasCost, "EntryPoint: insufficient deposit");
        deposits[payer] -= actualGasCost;

        if (paymaster != address(0)) {
            IPaymaster(paymaster).postOp(
                success ? PostOpMode.opSucceeded : PostOpMode.opReverted,
                paymasterContext,
                actualGasCost
            );
        }

        if (beneficiary != address(0) && actualGasCost > 0) {
            deposits[beneficiary] += actualGasCost;
        }

        emit UserOperationEvent(
            opHash,
            userOp.sender,
            paymaster,
            userOp.nonce,
            success,
            actualGasCost,
            gasUsed
        );
    }

    function _initAccount(address expectedSender, bytes calldata initCode) internal {
        address created = senderCreator.createSender(initCode);
        require(created == expectedSender, "EntryPoint: initCode must return sender");
        require(expectedSender.code.length > 0, "EntryPoint: sender not deployed");
    }
}
