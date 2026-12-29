// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./ECDSASignature.sol";
import "./HashBasedValidator.sol";

/**
 * @notice AND validator with independent owner and WOTS state for each account.
 * initData: abi.encode(address owner, bytes32 merkleRoot), exactly 64 bytes.
 * Signature: 65-byte r || s || v, then the existing 2400-byte Merkle WOTS
 * payload, optionally followed by its 32-byte atomic next-root commitment.
 * Both factors authorize the same UserOp hash; WOTS binds the next root as in
 * HashBasedValidator. No single-key mode, padding, or trailing bytes accepted.
 * Switching modules requires a fresh WOTS tree: never install a tree whose
 * secrets have been exposed in another validator's independent state.
 */
contract HybridValidator is HashBasedValidator {
    mapping(address => address) public owners;
    event OwnerSet(address indexed account, address indexed owner);

    function initAccount(address account, bytes calldata initData) public override {
        require(initData.length == 64, "HybridValidator: invalid init length");
        require(msg.sender == account, "ECDSAValidator: caller must be account");
        address owner = abi.decode(initData[:32], (address));
        require(owner != address(0), "ECDSAValidator: invalid owner");
        owners[account] = owner;
        emit OwnerSet(account, owner);
        HashBasedValidator.initAccount(account, initData[32:]);
    }

    function validateSignature(address account, bytes32 hash, bytes calldata signature)
        public
        override
        returns (uint256)
    {
        require(msg.sender == account, "HybridValidator: caller must be account");
        if (!_validLength(signature.length)) return 1;
        // This must precede ALL WOTS state mutation, including atomic rotation.
        if (ECDSASignature.check(owners[account], _ownerDigest(hash, signature), signature[:65]) != 0) return 1;
        return HashBasedValidator.validateSignature(account, hash, signature[65:]);
    }

    function checkSignature(address account, bytes32 hash, bytes calldata signature)
        public
        view
        override
        returns (uint256)
    {
        if (!_validLength(signature.length)) return 1;
        if (ECDSASignature.check(owners[account], _ownerDigest(hash, signature), signature[:65]) != 0) return 1;
        return HashBasedValidator.checkSignature(account, hash, signature[65:]);
    }

    /// @dev Both factors bind atomic rotation, not just the one-time factor.
    function _ownerDigest(bytes32 hash, bytes calldata signature) private pure returns (bytes32) {
        if (signature.length == SIGNATURE_BYTES + 97) {
            bytes32 next = bytes32(signature[65 + SIGNATURE_BYTES:]);
            if (next != bytes32(0)) return keccak256(abi.encode(hash, next));
        }
        return hash;
    }

    function _validLength(uint256 length) private pure returns (bool) {
        return length == SIGNATURE_BYTES + 65 || length == SIGNATURE_BYTES + 97;
    }
}
