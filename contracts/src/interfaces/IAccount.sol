// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./UserOperation.sol";

/**
 * @title IAccount
 * @notice Standard ERC-4337 Smart Account Interface
 */
interface IAccount {
    /**
     * @notice Validate user's signature and nonce
     * @param userOp the operation that is about to be executed.
     * @param userOpHash hash of the user's request data.
     * @param missingAccountFunds missing funds on the account's deposit in the entrypoint.
     * @return validationData package of validation details:
     *         0 for valid signature, 1 for invalid signature.
     */
    function validateUserOp(
        UserOperation calldata userOp,
        bytes32 userOpHash,
        uint256 missingAccountFunds
    ) external returns (uint256 validationData);
}

