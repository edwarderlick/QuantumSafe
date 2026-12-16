// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IValidator.sol";

/**
 * @title ECDSAValidator
 * @notice Standard secp256k1 ECDSA validator module for QuantumSafe smart accounts.
 * Compatible with MetaMask, WalletConnect, and standard EVM signers.
 */
contract ECDSAValidator is IValidator {
    // Account address => registered ECDSA owner
    mapping(address => address) public owners;

    event OwnerSet(address indexed account, address indexed owner);

    /**
     * @notice Initialize the ECDSA owner for a smart account.
     * @dev Only callable by the smart account itself.
     * @param account The smart account address.
     * @param initData ABI-encoded address of the ECDSA owner.
     */
    function initAccount(address account, bytes calldata initData) external override {
        require(msg.sender == account, "ECDSAValidator: caller must be account");
        address owner = abi.decode(initData, (address));
        require(owner != address(0), "ECDSAValidator: invalid owner");
        owners[account] = owner;
        emit OwnerSet(account, owner);
    }

    /**
     * @notice Validates an ECDSA signature over the userOpHash.
     * Supports both raw 32-byte digest signing and EIP-191 "\x19Ethereum Signed Message:\n32" format.
     * @param account The smart account.
     * @param userOpHash Canonical ERC-4337 UserOp hash.
     * @param signature 65-byte ECDSA signature (r, s, v).
     * @return validationData 0 for success, 1 for signature failure.
     */
    function validateSignature(
        address account,
        bytes32 userOpHash,
        bytes calldata signature
    ) external view override returns (uint256 validationData) {
        return _checkSignature(account, userOpHash, signature);
    }

    function checkSignature(
        address account,
        bytes32 userOpHash,
        bytes calldata signature
    ) external view override returns (uint256 validationData) {
        return _checkSignature(account, userOpHash, signature);
    }

    function _checkSignature(
        address account,
        bytes32 userOpHash,
        bytes calldata signature
    ) internal view returns (uint256 validationData) {
        address expectedOwner = owners[account];
        if (expectedOwner == address(0)) {
            return 1; // No owner configured
        }

        if (signature.length != 65) {
            return 1;
        }

        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 32))
            v := byte(0, calldataload(add(signature.offset, 64)))
        }

        // EIP-2 malleability check
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) {
            return 1;
        }

        if (v < 27) {
            v += 27;
        }
        if (v != 27 && v != 28) {
            return 1;
        }

        // Try raw hash first (standard ERC-4337)
        address signer = ecrecover(userOpHash, v, r, s);
        if (signer == expectedOwner) {
            return 0; // Success
        }

        // Try EIP-191 prefixed hash (common for web3 personal_sign)
        bytes32 ethSignedHash = keccak256(
            abi.encodePacked("\x19Ethereum Signed Message:\n32", userOpHash)
        );
        signer = ecrecover(ethSignedHash, v, r, s);
        if (signer == expectedOwner) {
            return 0; // Success
        }

        return 1; // Validation failed
    }
}

