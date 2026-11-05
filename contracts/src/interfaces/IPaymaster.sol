// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./UserOperation.sol";

enum PostOpMode {
    opSucceeded,
    opReverted,
    postOpReverted
}

/**
 * @title IPaymaster
 * @notice Standard ERC-4337 Paymaster interface
 */
interface IPaymaster {
    /**
     * @notice Payment validation: check if paymaster agrees to pay for the userOp.
     * @param userOp the user operation.
     * @param userOpHash hash of the user's request data.
     * @param maxCost the maximum cost of this transaction (based on maximum gas and gas price).
     * @return context value to send to a postOp method.
     * @return validationData 0 for success, 1 for rejected.
     */
    function validatePaymasterUserOp(
        UserOperation calldata userOp,
        bytes32 userOpHash,
        uint256 maxCost
    ) external view returns (bytes memory context, uint256 validationData);

    /**
     * @notice Post-operation handler.
     * @param mode enum with the outcome of the userOp call.
     * @param context value returned by validatePaymasterUserOp.
     * @param actualGasCost actual gas used so far by this userOp.
     */
    function postOp(
        PostOpMode mode,
        bytes calldata context,
        uint256 actualGasCost
    ) external;
}
