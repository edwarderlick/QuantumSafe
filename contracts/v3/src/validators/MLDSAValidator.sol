// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IValidator} from "../interfaces/IValidator.sol";
import {IMLDSAVerifier} from "../vendor/fireblocks/IMLDSAVerifier.sol";

/// @dev SSTORE2-style immutable data, with a STOP prefix. Contains public data only.
contract MLDSAPublicKey {
    constructor(bytes memory expandedKey) {
        bytes memory runtime = abi.encodePacked(hex"00", expandedKey);
        assembly ("memory-safe") { return(add(runtime, 32), mload(runtime)) }
    }
}

/// @notice Reusable FIPS 204 ML-DSA-44 keys for the existing v3 account interface.
/// @dev The account applies the UserOp/message domain BEFORE invoking this module.
///      initData = abi.encode(recoveryOwner, expandedPublicKey). The expanded key
///      is the committed public key, prepared using the vendored upstream code.
///      It is NOT an arbitrary pointer to a contract supplied by a caller.
contract MLDSAValidator is IValidator {
    uint256 public constant KEY_BYTES = 20544;
    uint256 public constant SIGNATURE_BYTES = 2420;
    uint256 public constant ROTATION_DELAY = 24 hours;
    IMLDSAVerifier public immutable verifier;
    mapping(address => address) public owners;
    mapping(address => address) public publicKeys;
    mapping(address => bytes32) public publicKeyHashes;
    mapping(address => uint256) public keyVersions;
    struct Rotation { bytes32 keyHash; uint64 executeAfter; }
    mapping(address => Rotation) public pendingRotations;

    // Inverse flag defaults to ON, including for previously initialized accounts.
    mapping(address => bool) private ownerRecoveryDisabled;
    error OwnerRecoveryDisabled();
    event OwnerRecoveryUpdated(address indexed account, bool enabled);
    error Unauthorized();
    error InvalidKey();
    error InactiveValidator();
    error RotationNotReady();
    event KeyInstalled(address indexed account, bytes32 indexed keyHash, address pointer, uint256 version);
    event KeyRotationProposed(address indexed account, bytes32 indexed keyHash, uint256 executeAfter);
    event KeyRotationCancelled(address indexed account);

    constructor(address verifier_) {
        require(verifier_.code.length > 0, "verifier has no code");
        verifier = IMLDSAVerifier(verifier_);
    }

    function supportsMessageSignatures() external pure returns (bool) { return true; }

    function initAccount(address account, bytes calldata initData) external {
        if (msg.sender != account) revert Unauthorized();
        (address owner, bytes memory expandedKey) = abi.decode(initData, (address, bytes));
        if (owner == address(0)) revert InvalidKey();
        owners[account] = owner;
        _install(account, expandedKey);
    }

    function validateSignature(address account, bytes32 digest, bytes calldata signature)
        external view virtual returns (uint256)
    { return _check(account, digest, signature); }

    function checkSignature(address account, bytes32 digest, bytes calldata signature)
        external view virtual returns (uint256)
    { return _check(account, digest, signature); }

    function _check(address account, bytes32 digest, bytes calldata signature)
        internal view virtual returns (uint256)
    {
        address pointer = publicKeys[account];
        if (pointer == address(0) || signature.length != SIGNATURE_BYTES) return 1;
        try verifier.verify(pointer, abi.encodePacked(digest), signature) returns (bool valid) {
            return valid ? 0 : 1;
        } catch { return 1; }
    }

    /// @notice Immediate rotation is an account call authorized by its CURRENT
    ///         primary signature (both factors for Hybrid ML-DSA).
    function rotateKey(bytes calldata expandedKey) external {
        _requireActive(msg.sender);
        _install(msg.sender, expandedKey);
    }

    function ownerRecoveryEnabled(address account) public view returns (bool) {
        return !ownerRecoveryDisabled[account];
    }

    /// @notice Requires an account call authenticated by its current protection.
    /// Key installation never resets the account's recovery preference.
    function setOwnerRecoveryEnabled(bool enabled) external {
        _requireActive(msg.sender);
        ownerRecoveryDisabled[msg.sender] = !enabled;
        if (!enabled) {
            delete pendingRotations[msg.sender];
            emit KeyRotationCancelled(msg.sender);
        }
        emit OwnerRecoveryUpdated(msg.sender, enabled);
    }

    /// @notice Wallet-owner recovery is explicitly delayed, never immediate.
    function proposeKeyRotation(address account, bytes32 keyHash) external {
        _requireOwner(account);
        if (keyHash == bytes32(0) || keyHash == publicKeyHashes[account]) revert InvalidKey();
        // A new proposal restarts the full delay; it cannot shorten an existing one.
        uint64 ready = uint64(block.timestamp + ROTATION_DELAY);
        pendingRotations[account] = Rotation(keyHash, ready);
        emit KeyRotationProposed(account, keyHash, ready);
    }

    function executeKeyRotation(address account, bytes calldata expandedKey) external {
        _requireOwner(account);
        Rotation memory pending = pendingRotations[account];
        if (pending.executeAfter == 0 || block.timestamp < pending.executeAfter) revert RotationNotReady();
        if (keccak256(expandedKey) != pending.keyHash) revert InvalidKey();
        _install(account, expandedKey);
    }

    function cancelKeyRotation(address account) external {
        _requireActive(account);
        if (msg.sender != account && msg.sender != owners[account]) revert Unauthorized();
        delete pendingRotations[account];
        emit KeyRotationCancelled(account);
    }

    function _requireOwner(address account) internal view {
        _requireActive(account);
        if (msg.sender != owners[account]) revert Unauthorized();
        if (!ownerRecoveryEnabled(account)) revert OwnerRecoveryDisabled();
    }

    function _requireActive(address account) internal view {
        (bool ok, bytes memory data) = account.staticcall(abi.encodeWithSignature("activeValidator()"));
        if (!ok || data.length != 32 || abi.decode(data, (address)) != address(this)) revert InactiveValidator();
    }

    function _install(address account, bytes memory expandedKey) internal {
        if (expandedKey.length != KEY_BYTES) revert InvalidKey();
        address pointer = address(new MLDSAPublicKey(expandedKey));
        bytes32 keyHash = keccak256(expandedKey);
        publicKeys[account] = pointer;
        publicKeyHashes[account] = keyHash;
        delete pendingRotations[account];
        emit KeyInstalled(account, keyHash, pointer, ++keyVersions[account]);
    }
}
