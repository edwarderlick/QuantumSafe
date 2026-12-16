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

    // Initialization flag
    bool public initialized;

    // Account version
    string public constant VERSION = "1.0.0-quantum-safe";

    event AccountInitialized(IEntryPoint indexed entryPoint, address indexed validator);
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
     * @notice Switches the active validator module (e.g., ECDSA to Post-Quantum or vice-versa).
     * Only executable via self-call (through a valid UserOperation) or EntryPoint.
     * @param _newValidator The new validator module.
     * @param _initData The initialization parameters for the new module.
     */
    function setValidator(
        address _newValidator,
        bytes calldata _initData
    ) external onlySelfOrEntryPoint {
        require(_newValidator != address(0), "QuantumSafeAccount: invalid validator");
        address oldValidator = activeValidator;
        activeValidator = _newValidator;

        IValidator(_newValidator).initAccount(address(this), _initData);

        emit ValidatorSwitched(oldValidator, _newValidator);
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

