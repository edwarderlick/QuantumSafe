// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title SenderCreator
 * @notice Deploys an ERC-4337 account from initCode.
 * @dev The factory call is made by this helper, not by the EntryPoint.
 *      Account execute/setValidator only trust the EntryPoint as msg.sender,
 *      so a factory call from here cannot drain or take over an existing account.
 */
contract SenderCreator {
    address public immutable entryPoint;

    constructor() {
        entryPoint = msg.sender;
    }

    /**
     * @param initCode 20-byte factory address concatenated with factory calldata.
     * @return sender Address returned by the factory, or address(0) if the call failed.
     */
    function createSender(bytes calldata initCode) external returns (address sender) {
        require(msg.sender == entryPoint, "SenderCreator: only EntryPoint");
        require(initCode.length >= 20, "SenderCreator: initCode too short");
        address factory = address(bytes20(initCode[0:20]));
        bytes memory initCallData = initCode[20:];
        bool success;
        assembly {
            success := call(gas(), factory, 0, add(initCallData, 0x20), mload(initCallData), 0, 32)
            sender := mload(0)
        }
        if (!success) {
            sender = address(0);
        }
    }
}
