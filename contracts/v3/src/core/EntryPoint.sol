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
        require(account != address(0), "EntryPoint: zero deposit account");
        deposits[account] += msg.value;
        emit Deposited(account, deposits[account]);
    }

    function withdrawTo(address payable withdrawAddress, uint256 withdrawAmount) external override nonReentrant {
        require(withdrawAddress != address(0), "EntryPoint: zero withdrawal address");
        require(deposits[msg.sender] >= withdrawAmount, "EntryPoint: insufficient deposit");
        deposits[msg.sender] -= withdrawAmount;
        (bool success,) = withdrawAddress.call{value: withdrawAmount}("");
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
        require(beneficiary != address(0), "EntryPoint: zero beneficiary");
        uint256 opslen = ops.length;
        require(opslen > 0, "EntryPoint: empty ops array");

        for (uint256 i = 0; i < opslen; i++) {
            _handleOp(ops[i], beneficiary);
        }
    }

    function _handleOp(UserOperation calldata userOp, address payable beneficiary) internal {
        require(userOp.sender != address(0), "EntryPoint: zero sender");
        require(
            (userOp.callGasLimit | userOp.verificationGasLimit | userOp.preVerificationGas | userOp.maxFeePerGas
                        | userOp.maxPriorityFeePerGas) <= type(uint120).max,
            "EntryPoint: gas field too large"
        );
        require(userOp.callGasLimit > 0 && userOp.verificationGasLimit > 0, "EntryPoint: zero gas limit");
        require(userOp.maxPriorityFeePerGas <= userOp.maxFeePerGas, "EntryPoint: priority exceeds fee");
        require(
            userOp.paymasterAndData.length == 0 || userOp.paymasterAndData.length >= 20,
            "EntryPoint: malformed paymaster data"
        );
        uint256 preGas = gasleft();
        bytes32 opHash = getUserOpHash(userOp);

        require(_useNonce(userOp.sender, userOp.nonce), "EntryPoint: invalid nonce");

        if (userOp.initCode.length > 0) {
            _initAccount(userOp.sender, userOp.initCode, userOp.verificationGasLimit);
        }

        require(userOp.sender.code.length > 0, "EntryPoint: sender not deployed");
        uint256 gasPrice = _gasPrice(userOp);
        uint256 gasLimit = userOp.callGasLimit + userOp.verificationGasLimit
            * (userOp.paymasterAndData.length == 0 ? 1 : 3) + userOp.preVerificationGas;
        require(gasLimit >= userOp.callGasLimit, "EntryPoint: gas limit overflow");
        uint256 maxCost = _mulGas(gasLimit, userOp.maxFeePerGas);

        address paymaster;
        bytes memory paymasterContext;

        if (userOp.paymasterAndData.length >= 20) {
            paymaster = address(bytes20(userOp.paymasterAndData[0:20]));
            require(paymaster.code.length > 0, "EntryPoint: invalid paymaster");
            require(deposits[paymaster] >= maxCost, "EntryPoint: paymaster deposit too low");

            uint256 pmValidationData;
            (paymasterContext, pmValidationData) = IPaymaster(paymaster)
            .validatePaymasterUserOp{gas: _verificationRemaining(userOp.verificationGasLimit, preGas)}(
                userOp, opHash, maxCost
            );
            require(pmValidationData == 0, "EntryPoint: paymaster validation failed");
            require(deposits[paymaster] >= maxCost, "EntryPoint: paymaster deposit too low");

            uint256 acctValidationData = IAccount(userOp.sender)
            .validateUserOp{gas: _verificationRemaining(userOp.verificationGasLimit, preGas)}(
                userOp, opHash, 0
            );
            require(acctValidationData == 0, "EntryPoint: account validation failed");
        } else {
            uint256 depositBefore = deposits[userOp.sender];
            uint256 missingFunds = depositBefore >= maxCost ? 0 : maxCost - depositBefore;

            uint256 acctValidationData = IAccount(userOp.sender)
            .validateUserOp{gas: _verificationRemaining(userOp.verificationGasLimit, preGas)}(
                userOp, opHash, missingFunds
            );
            require(acctValidationData == 0, "EntryPoint: account signature validation failed");
            // The account must actually have paid. missingFunds arithmetic is not a substitute.
            require(deposits[userOp.sender] >= maxCost, "EntryPoint: insufficient deposit");
        }

        require(preGas - gasleft() <= userOp.verificationGasLimit, "EntryPoint: verification gas exceeded");
        address payer = paymaster != address(0) ? paymaster : userOp.sender;
        // Lock prefund before execution. Nested withdrawal is also blocked by the shared guard.
        require(deposits[payer] >= maxCost, "EntryPoint: insufficient deposit");
        deposits[payer] -= maxCost;
        uint256 postOpReserve =
            paymaster == address(0) ? 0 : userOp.verificationGasLimit + userOp.verificationGasLimit / 63;
        require(
            gasleft() > userOp.callGasLimit + userOp.callGasLimit / 63 + postOpReserve + 50000,
            "EntryPoint: insufficient execution gas"
        );
        bool success = true;
        if (userOp.callData.length > 0) {
            (success,) = userOp.sender.call{gas: userOp.callGasLimit}(userOp.callData);
        }

        if (paymaster != address(0)) {
            // postOp receives the measured cost so far; final charging also includes postOp.
            uint256 costSoFar = _mulGas(preGas - gasleft() + userOp.preVerificationGas, gasPrice);
            IPaymaster(paymaster).postOp{gas: userOp.verificationGasLimit}(
                success ? PostOpMode.opSucceeded : PostOpMode.opReverted, paymasterContext, costSoFar
            );
        }
        uint256 gasUsed = preGas - gasleft() + userOp.preVerificationGas;
        uint256 actualGasCost = _mulGas(gasUsed, gasPrice);
        require(actualGasCost <= maxCost, "EntryPoint: prefund exceeded");
        deposits[payer] += maxCost - actualGasCost;
        deposits[beneficiary] += actualGasCost;

        emit UserOperationEvent(opHash, userOp.sender, paymaster, userOp.nonce, success, actualGasCost, gasUsed);
    }

    function _verificationRemaining(uint256 limit, uint256 preGas) internal view returns (uint256) {
        uint256 used = preGas - gasleft();
        require(used < limit, "EntryPoint: verification gas exceeded");
        return limit - used;
    }

    function _initAccount(address expectedSender, bytes calldata initCode, uint256 gasLimit) internal {
        address created = senderCreator.createSender{gas: gasLimit}(initCode);
        require(created == expectedSender, "EntryPoint: initCode must return sender");
        require(expectedSender.code.length > 0, "EntryPoint: sender not deployed");
    }
}
