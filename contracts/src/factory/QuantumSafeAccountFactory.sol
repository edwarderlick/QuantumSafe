// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../core/QuantumSafeAccount.sol";
import "../interfaces/IEntryPoint.sol";

/**
 * @title QuantumSafeAccountFactory
 * @notice Factory for deploying predictable CREATE2 QuantumSafe smart accounts.
 */
contract QuantumSafeAccountFactory {
    IEntryPoint public immutable entryPoint;

    /// @notice True for accounts this factory deployed (or already found at the CREATE2 address).
    mapping(address => bool) public isAccount;

    event AccountCreated(address indexed account, address indexed validator, uint256 salt);

    constructor(IEntryPoint _entryPoint) {
        entryPoint = _entryPoint;
    }

    /**
     * @notice Deploy a new QuantumSafeAccount with a deterministic CREATE2 address.
     * @param validator The initial validator module (e.g. ECDSA or Hash-Based PQ).
     * @param initData The initial configuration for the validator.
     * @param salt Unique deployment salt.
     */
    function createAccount(
        address validator,
        bytes memory initData,
        uint256 salt
    ) external returns (QuantumSafeAccount account) {
        address addr = getAddress(validator, initData, salt);
        uint256 codeSize = addr.code.length;

        if (codeSize > 0) {
            isAccount[addr] = true;
            return QuantumSafeAccount(payable(addr));
        }

        bytes memory bytecode = bytes.concat(
            type(QuantumSafeAccount).creationCode,
            abi.encode(entryPoint)
        );

        bytes32 finalSalt = keccak256(abi.encodePacked(validator, keccak256(initData), salt));

        assembly {
            account := create2(0, add(bytecode, 32), mload(bytecode), finalSalt)
        }

        require(address(account) != address(0), "AccountFactory: create2 failed");

        account.initialize(validator, initData);
        isAccount[address(account)] = true;

        emit AccountCreated(address(account), validator, salt);
    }

    /**
     * @notice Predicts the CREATE2 address for an account before deployment.
     */
    function getAddress(
        address validator,
        bytes memory initData,
        uint256 salt
    ) public view returns (address) {
        bytes memory bytecode = bytes.concat(
            type(QuantumSafeAccount).creationCode,
            abi.encode(entryPoint)
        );

        bytes32 finalSalt = keccak256(abi.encodePacked(validator, keccak256(initData), salt));

        bytes32 hash = keccak256(
            abi.encodePacked(
                bytes1(0xff),
                address(this),
                finalSalt,
                keccak256(bytecode)
            )
        );

        return address(uint160(uint256(hash)));
    }
}
