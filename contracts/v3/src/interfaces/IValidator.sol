// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./UserOperation.sol";

/**
 * @title IValidator
 * @notice Modular validator interface for QuantumSafe smart accounts.
 * Allows plug-and-play authorization models (ECDSA, Hash-based PQ, WebAuthn, Multi-sig).
 */
interface IValidator {
    function supportsMessageSignatures() external pure returns (bool);
    /**
     * @notice Initialize or configure validator state for a specific account.
     * @param account The smart account address.
     * @param initData Validator-specific configuration (e.g. ECDSA owner address or PQ public key commitment).
     */
    function initAccount(address account, bytes calldata initData) external;

    /**
     * @notice Validate signature for a userOpHash.
     * @dev May mutate state to enforce one-time post-quantum signature consumption.
     * @param account The smart account executing the userOp.
     * @param userOpHash Canonical hash of the UserOperation.
     * @param signature The signature bytes attached to the userOp.
     * @return validationData 0 on success, 1 on signature failure.
     */
    function validateSignature(address account, bytes32 userOpHash, bytes calldata signature)
        external
        returns (uint256 validationData);

    /**
     * @notice Read-only signature check. Must not write storage (EIP-1271 uses staticcall).
     * @return validationData 0 on success, 1 on signature failure.
     */
    function checkSignature(address account, bytes32 userOpHash, bytes calldata signature)
        external
        view
        returns (uint256 validationData);
}
