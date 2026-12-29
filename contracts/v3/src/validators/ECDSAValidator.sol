// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IValidator.sol";
import "./ECDSASignature.sol";

/**
 * @title ECDSAValidator
 * @notice Standard secp256k1 ECDSA validator module for QuantumSafe smart accounts.
 * Compatible with MetaMask, WalletConnect, and standard EVM signers.
 */
contract ECDSAValidator is IValidator {
    function supportsMessageSignatures() external pure returns (bool) {
        return true;
    }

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
        require(initData.length == 32, "ECDSAValidator: invalid init length");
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
    function validateSignature(address account, bytes32 userOpHash, bytes calldata signature)
        external
        view
        override
        returns (uint256 validationData)
    {
        return _checkSignature(account, userOpHash, signature);
    }

    function checkSignature(address account, bytes32 userOpHash, bytes calldata signature)
        external
        view
        override
        returns (uint256 validationData)
    {
        return _checkSignature(account, userOpHash, signature);
    }

    function _checkSignature(address account, bytes32 userOpHash, bytes calldata signature)
        internal
        view
        returns (uint256 validationData)
    {
        return ECDSASignature.check(owners[account], userOpHash, signature);
    }
}

