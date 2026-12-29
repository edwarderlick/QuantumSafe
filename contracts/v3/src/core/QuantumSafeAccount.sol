// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IAccount.sol";
import "../interfaces/IEntryPoint.sol";
import "../interfaces/IValidator.sol";
import "../interfaces/UserOperation.sol";
import "../validators/ECDSASignature.sol";

/**
 * @title QuantumSafeAccount
 * @notice Modular ERC-4337 Smart Account featuring switchable Post-Quantum and ECDSA validation.
 *
 * Architecture:
 * - Decoupled validation: Signature validation is delegated to an active validator module.
 * - Seamless validator switching: The account can switch from classical ECDSA (MetaMask/WalletConnect)
 *   to post-quantum hash-based Winternitz OTS at any time through standard UserOperations.
 * - Gas sponsorship ready: Compatible with ERC-4337 Paymasters.
 * - EIP-1271 Smart Contract signature verification support.
 */
contract QuantumSafeAccount is IAccount {
    IEntryPoint public immutable entryPoint;

    // Active signature validator module (ECDSAValidator, HashBasedValidator, etc.)
    address public activeValidator;

    // Pending timelocked validator switch
    struct PendingValidatorSwitch {
        address newValidator;
        bytes32 initDataHash;
        uint64 executeAfter;
    }

    PendingValidatorSwitch public pendingValidatorSwitch;

    // Initialization flag
    bool public initialized;

    // Account version
    string public constant VERSION = "3.0.0-quantum-safe";

    // Timelock delay before a proposed validator switch can be executed
    uint256 public constant VALIDATOR_SWITCH_DELAY = 24 hours;

    uint256 public constant SESSION_KEYS_VERSION = 1;
    uint256 public constant MAX_SESSION_DURATION = 30 days;
    uint256 public constant MAX_BATCH_SIZE = 20;
    bytes4 public constant SESSION_SIGNATURE_MAGIC = 0x5153534b; // QSSK

    struct SessionKey {
        bool active;
        uint48 validAfter;
        uint48 validUntil;
        uint256 maxPerTx;
        uint256 maxTotal;
        uint256 spent;
        address allowedTarget;
    }

    mapping(address => SessionKey) private sessionKeys;
    // Self-funded sessions also reserve their maximum gas cost from maxTotal.
    // Otherwise a delegated key could bypass its transfer cap through gas fees.
    mapping(address => uint256) public sessionGasReserved;

    event SessionKeyAdded(
        address indexed key,
        uint48 validAfter,
        uint48 validUntil,
        uint256 maxPerTx,
        uint256 maxTotal,
        address allowedTarget
    );
    event SessionKeyRevoked(address indexed key);

    event AccountInitialized(IEntryPoint indexed entryPoint, address indexed validator);
    event ValidatorSwitchProposed(
        address indexed oldValidator, address indexed newValidator, bytes32 initDataHash, uint64 executeAfter
    );
    event ValidatorSwitchCanceled(address indexed canceledValidator);
    event ValidatorSwitched(address indexed oldValidator, address indexed newValidator);
    event Executed(address indexed target, uint256 value, bytes data);

    modifier onlyEntryPoint() {
        require(msg.sender == address(entryPoint), "QuantumSafeAccount: only EntryPoint");
        _;
    }

    modifier onlySelfOrEntryPoint() {
        require(
            msg.sender == address(this) || msg.sender == address(entryPoint),
            "QuantumSafeAccount: unauthorized execution"
        );
        _;
    }

    constructor(IEntryPoint _entryPoint) {
        require(address(_entryPoint).code.length > 0, "QuantumSafeAccount: invalid EntryPoint");
        entryPoint = _entryPoint;
    }

    /**
     * @notice Initializes the account with an active validator module and its credentials.
     * @param _validator The validator module address (e.g. ECDSAValidator or HashBasedValidator).
     * @param _initData Configuration data for the validator module.
     */
    function initialize(address _validator, bytes calldata _initData) external {
        require(!initialized, "QuantumSafeAccount: already initialized");
        require(_validator.code.length > 0, "QuantumSafeAccount: invalid validator");
        initialized = true;

        activeValidator = _validator;
        IValidator(_validator).initAccount(address(this), _initData);

        emit AccountInitialized(entryPoint, _validator);
    }

    /**
     * @notice ERC-4337 UserOperation validation function.
     * Called by the EntryPoint during verification phase.
     */
    function validateUserOp(UserOperation calldata userOp, bytes32 userOpHash, uint256 missingAccountFunds)
        external
        override
        onlyEntryPoint
        returns (uint256 validationData)
    {
        require(activeValidator != address(0), "QuantumSafeAccount: no validator");

        if (userOp.sender != address(this)) return 1;

        // The session format has its own exact length and magic, disjoint from
        // all primary formats. Session validation NEVER calls the PQ validator.
        if (userOp.signature.length == 89) {
            validationData = _validateSession(userOp, userOpHash);
        } else {
            validationData = IValidator(activeValidator)
                .validateSignature(address(this), userOpSigningHash(userOpHash), userOp.signature);
        }

        // Pre-fund the EntryPoint deposit if needed
        if (missingAccountFunds > 0) {
            (bool success,) = payable(msg.sender).call{value: missingAccountFunds}("");
            require(success, "QuantumSafeAccount: failed to pay missing funds");
        }

        return validationData;
    }

    /**
     * @notice Authorize a fresh key through a PRIMARY-validated UserOperation.
     * Session UserOps cannot call this method, executeBatch, or any self-call.
     * A key can never be re-registered, so revocation cannot revive old signatures.
     */
    function addSessionKey(
        address key,
        uint48 validAfter,
        uint48 validUntil,
        uint256 maxPerTx,
        uint256 maxTotal,
        address allowedTarget
    ) external onlySelfOrEntryPoint {
        require(key != address(0) && key != address(this), "Session: invalid key");
        require(sessionKeys[key].validUntil == 0, "Session: key already registered");
        require(
            validUntil > validAfter && validUntil > block.timestamp && validUntil - validAfter <= MAX_SESSION_DURATION
                && uint256(validUntil) <= block.timestamp + MAX_SESSION_DURATION,
            "Session: invalid duration"
        );
        require(maxPerTx > 0 && maxTotal > 0 && maxPerTx <= maxTotal, "Session: invalid limits");
        require(allowedTarget != address(this), "Session: self target");
        sessionKeys[key] = SessionKey(true, validAfter, validUntil, maxPerTx, maxTotal, 0, allowedTarget);
        emit SessionKeyAdded(key, validAfter, validUntil, maxPerTx, maxTotal, allowedTarget);
    }

    function revokeSessionKey(address key) external onlySelfOrEntryPoint {
        require(sessionKeys[key].active, "Session: inactive key");
        sessionKeys[key].active = false;
        emit SessionKeyRevoked(key);
    }

    function getSessionKey(address key) external view returns (SessionKey memory) {
        return sessionKeys[key];
    }

    /**
     * @dev Signature = QSSK(4) || key(20) || r(32) || s(32) || v(1).
     * Signs keccak256(abi.encode("QUANTUMSAFE_SESSION_V1", chainid, account, userOpHash)).
     * Only canonical execute(dest, value, bytes("")) (132 bytes) is accepted.
     * Failed executions conservatively retain the validation-time reservation.
     */
    function _validateSession(UserOperation calldata op, bytes32 opHash) internal returns (uint256) {
        bytes calldata sig = op.signature;
        if (sig.length != 89 || bytes4(sig[:4]) != SESSION_SIGNATURE_MAGIC || op.sender != address(this)) return 1;
        address key = address(bytes20(sig[4:24]));
        SessionKey storage session = sessionKeys[key];
        if (!session.active || block.timestamp < session.validAfter || block.timestamp > session.validUntil) return 1;
        bytes calldata callData = op.callData;
        if (callData.length != 132 || bytes4(callData[:4]) != this.execute.selector) return 1;
        uint256 targetWord;
        uint256 value;
        uint256 offset;
        uint256 dataLength;
        assembly {
            targetWord := calldataload(add(callData.offset, 4))
            value := calldataload(add(callData.offset, 36))
            offset := calldataload(add(callData.offset, 68))
            dataLength := calldataload(add(callData.offset, 100))
        }
        if (targetWord > type(uint160).max || offset != 96 || dataLength != 0) return 1;
        address target = address(uint160(targetWord));
        if (
            target == address(0) || target == address(this)
                || (session.allowedTarget != address(0) && target != session.allowedTarget)
        ) return 1;
        if (value > session.maxPerTx || value > session.maxTotal - session.spent) return 1;
        uint256 remaining = session.maxTotal - session.spent - value;
        uint256 reserved = sessionGasReserved[key];
        if (reserved > remaining) return 1;
        remaining -= reserved;
        uint256 gasCost;
        if (op.paymasterAndData.length < 20) {
            // Bound all arithmetic explicitly: malformed gas fields return failure.
            if (op.callGasLimit > type(uint256).max - op.verificationGasLimit) return 1;
            uint256 gasLimit = op.callGasLimit + op.verificationGasLimit;
            if (op.preVerificationGas > type(uint256).max - gasLimit) return 1;
            gasLimit += op.preVerificationGas;
            if (op.maxFeePerGas != 0 && gasLimit > remaining / op.maxFeePerGas) return 1;
            gasCost = gasLimit * op.maxFeePerGas;
        }
        bytes32 digest = keccak256(abi.encode("QUANTUMSAFE_SESSION_V1", block.chainid, address(this), opHash));
        if (ECDSASignature.check(key, digest, sig[24:]) != 0) return 1;
        session.spent += value;
        sessionGasReserved[key] = reserved + gasCost;
        return 0;
    }

    /**
     * @notice Disabled since v2. Use the 24-hour timelocked proposeValidatorSwitch / executeValidatorSwitch flow.
     */
    function setValidator(address, bytes calldata) external onlySelfOrEntryPoint {
        revert("QuantumSafeAccount: use 24h timelocked proposeValidatorSwitch and executeValidatorSwitch");
    }

    /**
     * @notice Proposes a validator switch subject to VALIDATOR_SWITCH_DELAY (24 hours).
     * Only executable via self-call (through a valid UserOperation) or EntryPoint.
     * @param _newValidator The new validator module.
     * @param _initData The initialization parameters for the new module.
     */
    function proposeValidatorSwitch(address _newValidator, bytes calldata _initData) external onlySelfOrEntryPoint {
        require(_newValidator.code.length > 0, "QuantumSafeAccount: invalid validator");
        require(_newValidator != activeValidator, "QuantumSafeAccount: validator already active");
        require(pendingValidatorSwitch.newValidator == address(0), "QuantumSafeAccount: switch already pending");
        require(block.timestamp <= type(uint64).max - VALIDATOR_SWITCH_DELAY, "QuantumSafeAccount: time overflow");
        bytes32 initDataHash = keccak256(_initData);
        uint64 executeAfter = uint64(block.timestamp + VALIDATOR_SWITCH_DELAY);
        pendingValidatorSwitch = PendingValidatorSwitch({
            newValidator: _newValidator, initDataHash: initDataHash, executeAfter: executeAfter
        });
        emit ValidatorSwitchProposed(activeValidator, _newValidator, initDataHash, executeAfter);
    }

    /**
     * @notice Executes a previously proposed validator switch after the 24-hour timelock elapses.
     * Only executable via self-call (through a valid UserOperation) or EntryPoint.
     * @param _newValidator The proposed validator module.
     * @param _initData The exact initialization parameters matching initDataHash.
     */
    function executeValidatorSwitch(address _newValidator, bytes calldata _initData) external onlySelfOrEntryPoint {
        PendingValidatorSwitch memory pending = pendingValidatorSwitch;
        require(pending.newValidator != address(0), "QuantumSafeAccount: no pending validator switch");
        require(pending.newValidator == _newValidator, "QuantumSafeAccount: validator mismatch");
        require(pending.initDataHash == keccak256(_initData), "QuantumSafeAccount: initData mismatch");
        require(block.timestamp >= pending.executeAfter, "QuantumSafeAccount: validator switch timelocked");

        delete pendingValidatorSwitch;
        address oldValidator = activeValidator;
        activeValidator = _newValidator;

        IValidator(_newValidator).initAccount(address(this), _initData);

        emit ValidatorSwitched(oldValidator, _newValidator);
    }

    /**
     * @notice Cancels an active pending validator switch.
     * Only executable via self-call (through a valid UserOperation) or EntryPoint.
     */
    function cancelValidatorSwitch() external onlySelfOrEntryPoint {
        address canceled = pendingValidatorSwitch.newValidator;
        require(canceled != address(0), "QuantumSafeAccount: no pending validator switch");
        delete pendingValidatorSwitch;
        emit ValidatorSwitchCanceled(canceled);
    }

    /**
     * @notice Execute a single call.
     */
    function execute(address target, uint256 value, bytes calldata data)
        external
        onlySelfOrEntryPoint
        returns (bytes memory result)
    {
        require(target != address(0), "QuantumSafeAccount: zero target");
        bool success;
        (success, result) = target.call{value: value}(data);
        if (!success) {
            assembly {
                returndatacopy(0, 0, returndatasize())
                revert(0, returndatasize())
            }
        }
        emit Executed(target, value, data);
    }

    /**
     * @notice Execute batch calls.
     */
    function executeBatch(address[] calldata targets, uint256[] calldata values, bytes[] calldata datas)
        external
        onlySelfOrEntryPoint
        returns (bytes[] memory results)
    {
        require(
            targets.length == values.length && values.length == datas.length,
            "QuantumSafeAccount: array lengths mismatch"
        );
        require(targets.length > 0 && targets.length <= MAX_BATCH_SIZE, "QuantumSafeAccount: invalid batch size");
        results = new bytes[](targets.length);
        for (uint256 i = 0; i < targets.length; i++) {
            require(targets[i] != address(0), "QuantumSafeAccount: zero target");
            (bool success, bytes memory result) = targets[i].call{value: values[i]}(datas[i]);
            if (!success) {
                assembly {
                    returndatacopy(0, 0, returndatasize())
                    revert(0, returndatasize())
                }
            }
            // ERC-20 transfer can report failure without reverting. Preserve
            // generic multicall behavior for every other selector; support
            // no-return tokens, but never commit a false/malformed transfer.
            if (datas[i].length == 68 && bytes4(datas[i][:4]) == 0xa9059cbb) {
                require(targets[i].code.length > 0, "QuantumSafeAccount: token has no code");
                require(
                    result.length == 0 || (result.length == 32 && uint256(bytes32(result)) == 1),
                    "QuantumSafeAccount: token transfer failed"
                );
            }
            results[i] = result;
            emit Executed(targets[i], values[i], datas[i]);
        }
    }

    /// @notice Distinct v3 domains bind purpose, chain, account and trusted EntryPoint.
    function userOpSigningHash(bytes32 hash) public view returns (bytes32) {
        return keccak256(abi.encode("QUANTUMSAFE_USEROP_V3", block.chainid, address(this), address(entryPoint), hash));
    }

    function messageSigningHash(bytes32 hash) public view returns (bytes32) {
        return keccak256(abi.encode("QUANTUMSAFE_MESSAGE_V3", block.chainid, address(this), address(entryPoint), hash));
    }

    /**
     * @notice EIP-1271 signature verification.
     * @dev staticcall forbids state changes, so this uses checkSignature (view),
     *      not validateSignature. One-time-key modules explicitly disable message signatures.
     */
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4 magicValue) {
        (bool supported, bytes memory capability) =
            activeValidator.staticcall(abi.encodeWithSelector(IValidator.supportsMessageSignatures.selector));
        if (activeValidator != address(0) && supported && capability.length == 32 && uint256(bytes32(capability)) == 1)
        {
            (bool success, bytes memory result) = activeValidator.staticcall(
                abi.encodeWithSelector(
                    IValidator.checkSignature.selector, address(this), messageSigningHash(hash), signature
                )
            );
            if (success && result.length == 32) {
                uint256 val = abi.decode(result, (uint256));
                if (val == 0) {
                    return 0x1626ba7e; // ERC1271 magic value
                }
            }
        }
        return 0xffffffff;
    }

    /**
     * @notice Accept native currency transfers (QMS tokens).
     */
    receive() external payable {}
}

