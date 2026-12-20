// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IAccount.sol";
import "../interfaces/IEntryPoint.sol";
import "../interfaces/IValidator.sol";
import "../interfaces/UserOperation.sol";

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

    // Pending timelocked validator switch (v2)
    struct PendingValidatorSwitch {
        address newValidator;
        bytes32 initDataHash;
        uint64 executeAfter;
    }

    PendingValidatorSwitch public pendingValidatorSwitch;

    // Initialization flag
    bool public initialized;

    // Account version
    string public constant VERSION = "2.0.0-quantum-safe";

    // Timelock delay before a proposed validator switch can be executed
    uint256 public constant VALIDATOR_SWITCH_DELAY = 24 hours;

    event AccountInitialized(IEntryPoint indexed entryPoint, address indexed validator);
    event ValidatorSwitchProposed(
        address indexed oldValidator,
        address indexed newValidator,
        bytes32 initDataHash,
        uint64 executeAfter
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
        entryPoint = _entryPoint;
    }

    /**
     * @notice Initializes the account with an active validator module and its credentials.
     * @param _validator The validator module address (e.g. ECDSAValidator or HashBasedValidator).
     * @param _initData Configuration data for the validator module.
     */
    function initialize(address _validator, bytes calldata _initData) external {
        require(!initialized, "QuantumSafeAccount: already initialized");
        require(_validator != address(0), "QuantumSafeAccount: invalid validator");
        initialized = true;

        activeValidator = _validator;
        IValidator(_validator).initAccount(address(this), _initData);

        emit AccountInitialized(entryPoint, _validator);
    }

    /**
     * @notice ERC-4337 UserOperation validation function.
     * Called by the EntryPoint during verification phase.
     */
    function validateUserOp(
        UserOperation calldata userOp,
        bytes32 userOpHash,
        uint256 missingAccountFunds
    ) external override onlyEntryPoint returns (uint256 validationData) {
        require(activeValidator != address(0), "QuantumSafeAccount: no validator");

        // Delegate signature verification to the active validator module
        validationData = IValidator(activeValidator).validateSignature(
            address(this),
            userOpHash,
            userOp.signature
        );

        // Pre-fund the EntryPoint deposit if needed
        if (missingAccountFunds > 0) {
            (bool success, ) = payable(msg.sender).call{value: missingAccountFunds}("");
            require(success, "QuantumSafeAccount: failed to pay missing funds");
        }

        return validationData;
    }

    /**
     * @notice Disabled in v2. Use the 24-hour timelocked proposeValidatorSwitch / executeValidatorSwitch flow.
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
    function proposeValidatorSwitch(
        address _newValidator,
        bytes calldata _initData
    ) external onlySelfOrEntryPoint {
        require(_newValidator != address(0), "QuantumSafeAccount: invalid validator");
        bytes32 initDataHash = keccak256(_initData);
        uint64 executeAfter = uint64(block.timestamp + VALIDATOR_SWITCH_DELAY);
        pendingValidatorSwitch = PendingValidatorSwitch({
            newValidator: _newValidator,
            initDataHash: initDataHash,
            executeAfter: executeAfter
        });
        emit ValidatorSwitchProposed(activeValidator, _newValidator, initDataHash, executeAfter);
    }

    /**
     * @notice Executes a previously proposed validator switch after the 24-hour timelock elapses.
     * Only executable via self-call (through a valid UserOperation) or EntryPoint.
     * @param _newValidator The proposed validator module.
     * @param _initData The exact initialization parameters matching initDataHash.
     */
    function executeValidatorSwitch(
        address _newValidator,
        bytes calldata _initData
    ) external onlySelfOrEntryPoint {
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
    function execute(
        address target,
        uint256 value,
        bytes calldata data
    ) external onlySelfOrEntryPoint returns (bytes memory result) {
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
    function executeBatch(
        address[] calldata targets,
        uint256[] calldata values,
        bytes[] calldata datas
    ) external onlySelfOrEntryPoint returns (bytes[] memory results) {
        require(
            targets.length == values.length && values.length == datas.length,
            "QuantumSafeAccount: array lengths mismatch"
        );
        results = new bytes[](targets.length);
        for (uint256 i = 0; i < targets.length; i++) {
            (bool success, bytes memory result) = targets[i].call{value: values[i]}(datas[i]);
            if (!success) {
                assembly {
                    returndatacopy(0, 0, returndatasize())
                    revert(0, returndatasize())
                }
            }
            results[i] = result;
            emit Executed(targets[i], values[i], datas[i]);
        }
    }

    /**
     * @notice EIP-1271 signature verification.
     * @dev staticcall forbids state changes, so this uses checkSignature (view),
     *      not validateSignature (which records used Winternitz leaves).
     */
    function isValidSignature(
        bytes32 hash,
        bytes calldata signature
    ) external view returns (bytes4 magicValue) {
        if (activeValidator != address(0)) {
            (bool success, bytes memory result) = activeValidator.staticcall(
                abi.encodeWithSelector(IValidator.checkSignature.selector, address(this), hash, signature)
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

