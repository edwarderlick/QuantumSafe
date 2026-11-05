// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IEntryPoint.sol";
import "../interfaces/IAccount.sol";
import "../interfaces/IPaymaster.sol";
import "../interfaces/UserOperation.sol";

/**
 * @title EntryPoint
 * @notice Canonical ERC-4337 EntryPoint implementation for QuantumSafe ecosystem.
 * Coordinates UserOperation verification, account deployment, gas payment, and transaction execution.
 */
contract EntryPoint is IEntryPoint {
    using UserOperationLib for UserOperation;

    // Deposits for gas payment: account => balance
    mapping(address => uint256) public deposits;

    // 2D Nonce tracking: sender => key (upper 192 bits) => sequence (lower 64 bits)
    mapping(address => mapping(uint192 => uint64)) internal _nonces;

    receive() external payable {
        depositTo(msg.sender);
    }

    /**
     * @notice Deposit native tokens (QMS) for an account or paymaster.
     */
    function depositTo(address account) public payable override {
        deposits[account] += msg.value;
        emit Deposited(account, deposits[account]);
    }

    /**
     * @notice Withdraw deposited native tokens.
     */
    function withdrawTo(address payable withdrawAddress, uint256 withdrawAmount) external override {
        require(deposits[msg.sender] >= withdrawAmount, "EntryPoint: insufficient deposit");
        deposits[msg.sender] -= withdrawAmount;
        (bool success, ) = withdrawAddress.call{value: withdrawAmount}("");
        require(success, "EntryPoint: withdrawal failed");
        emit Withdrawn(msg.sender, withdrawAddress, withdrawAmount);
    }

    /**
     * @notice Returns the current deposit balance of an account or paymaster.
     */
    function balanceOf(address account) external view override returns (uint256) {
        return deposits[account];
    }

    /**
     * @notice Returns current nonce for a sender given a key.
     */
    function getNonce(address sender, uint192 key) public view override returns (uint256) {
        return (uint256(key) << 64) | _nonces[sender][key];
    }

    /**
     * @notice Increments and returns the next nonce for a sender.
     */
    function _useNonce(address sender, uint256 nonce) internal returns (bool) {
        uint192 key = uint192(nonce >> 64);
        uint64 seq = uint64(nonce);
        if (_nonces[sender][key] != seq) {
            return false;
        }
        _nonces[sender][key]++;
        return true;
    }

    /**
     * @notice Compute the canonical EIP-4337 UserOperation hash.
     */
    function getUserOpHash(UserOperation calldata userOp) public view override returns (bytes32) {
        return userOp.hash(address(this), block.chainid);
    }

    /**
     * @notice Execute a batch of UserOperations.
     * @param ops Array of UserOperations to execute.
     * @param beneficiary Address receiving collected gas fees.
     */
    function handleOps(UserOperation[] calldata ops, address payable beneficiary) external override {
        uint256 opslen = ops.length;
        require(opslen > 0, "EntryPoint: empty ops array");

        for (uint256 i = 0; i < opslen; i++) {
            _handleOp(ops[i], beneficiary);
        }
    }

    /**
     * @notice Process an individual UserOperation.
     */
    function _handleOp(UserOperation calldata userOp, address payable beneficiary) internal {
        uint256 preGas = gasleft();
        bytes32 opHash = getUserOpHash(userOp);

        // 1. Validate Nonce
        require(_useNonce(userOp.sender, userOp.nonce), "EntryPoint: invalid nonce");

        // 2. Account Deployment (if initCode provided)
        if (userOp.initCode.length > 0) {
            _initAccount(userOp.sender, userOp.initCode);
        }

        // 3. Payment & Validation
        address paymaster;
        bytes memory paymasterContext;
        uint256 maxCost = (userOp.callGasLimit + userOp.verificationGasLimit + userOp.preVerificationGas) * userOp.maxFeePerGas;
        if (maxCost == 0) {
            maxCost = 1000000 * (block.basefee + 1 gwei);
        }

        if (userOp.paymasterAndData.length >= 20) {
            paymaster = address(bytes20(userOp.paymasterAndData[0:20]));
            require(deposits[paymaster] >= maxCost, "EntryPoint: paymaster deposit too low");

            // Validate with Paymaster
            uint256 pmValidationData;
            (paymasterContext, pmValidationData) = IPaymaster(paymaster).validatePaymasterUserOp(
                userOp,
                opHash,
                maxCost
            );
            require(pmValidationData == 0, "EntryPoint: paymaster validation failed");

            // Validate with Account (no missing funds required since paymaster pays)
            uint256 acctValidationData = IAccount(userOp.sender).validateUserOp(userOp, opHash, 0);
            require(acctValidationData == 0, "EntryPoint: account validation failed");
        } else {
            // Self-funded account
            uint256 missingFunds = 0;
            if (deposits[userOp.sender] < maxCost) {
                missingFunds = maxCost - deposits[userOp.sender];
            }

            uint256 depositBefore = deposits[userOp.sender];
            uint256 acctValidationData = IAccount(userOp.sender).validateUserOp(
                userOp,
                opHash,
                missingFunds
            );
            require(acctValidationData == 0, "EntryPoint: account signature validation failed");
            require(
                deposits[userOp.sender] >= maxCost || (depositBefore + missingFunds) >= maxCost,
                "EntryPoint: insufficient deposit"
            );
        }

        // 4. Execution Phase
        bool success = false;
        if (userOp.callData.length > 0) {
            (success, ) = userOp.sender.call{gas: userOp.callGasLimit}(userOp.callData);
        }

        // 5. Post-Execution & Gas Settlement
        uint256 gasUsed = preGas - gasleft() + userOp.preVerificationGas;
        uint256 actualGasCost = gasUsed * (userOp.maxFeePerGas > 0 ? userOp.maxFeePerGas : (block.basefee + 1 gwei));

        if (paymaster != address(0)) {
            if (deposits[paymaster] >= actualGasCost) {
                deposits[paymaster] -= actualGasCost;
            } else {
                actualGasCost = deposits[paymaster];
                deposits[paymaster] = 0;
            }
            IPaymaster(paymaster).postOp(
                success ? PostOpMode.opSucceeded : PostOpMode.opReverted,
                paymasterContext,
                actualGasCost
            );
        } else {
            if (deposits[userOp.sender] >= actualGasCost) {
                deposits[userOp.sender] -= actualGasCost;
            } else {
                actualGasCost = deposits[userOp.sender];
                deposits[userOp.sender] = 0;
            }
        }

        // Refund/reward beneficiary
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

    /**
     * @notice Deploys an account using the factory specified in initCode.
     */
    function _initAccount(address expectedSender, bytes calldata initCode) internal {
        require(initCode.length >= 20, "EntryPoint: invalid initCode");
        address factory = address(bytes20(initCode[0:20]));
        bytes calldata initCallData = initCode[20:];

        (bool success, bytes memory ret) = factory.call(initCallData);
        require(success, "EntryPoint: account deployment failed");

        address deployed = address(uint160(uint256(bytes32(ret))));
        require(
            deployed == expectedSender || expectedSender.code.length > 0,
            "EntryPoint: deployed address mismatch"
        );
    }
}

