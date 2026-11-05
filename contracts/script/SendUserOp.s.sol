// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "forge-std/console.sol";
import "../src/core/EntryPoint.sol";
import "../src/core/QuantumSafeAccount.sol";
import "../src/factory/QuantumSafeAccountFactory.sol";
import "../src/validators/ECDSAValidator.sol";
import "../src/validators/HashBasedValidator.sol";
import "../src/paymasters/BasicPaymaster.sol";
import "../src/interfaces/UserOperation.sol";

/**
 * @title SendUserOp
 * @notice Demonstrates creating a QuantumSafe account and dispatching a sponsored UserOperation on QMS Testnet.
 */
contract SendUserOp is Script {
    using UserOperationLib for UserOperation;

    struct Config {
        address entryPoint;
        address factory;
        address ecdsaValidator;
        address paymaster;
    }

    function run() external {
        uint256 signerKey = vm.envOr("SIGNER_PRIVATE_KEY", uint256(0));
        if (signerKey == 0) {
            signerKey = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        }
        if (signerKey == 0) {
            signerKey = vm.envOr("PRIVATE_KEY", uint256(0));
        }
        require(signerKey != 0, "No signer key provided. Set SIGNER_PRIVATE_KEY or DEPLOYER_PRIVATE_KEY in .env");
        address signerAddress = vm.addr(signerKey);

        Config memory cfg = _loadConfig();

        console.log("--- Executing UserOp on QMS Testnet ---");
        console.log("Signer / Owner    :", signerAddress);
        console.log("EntryPoint        :", cfg.entryPoint);
        console.log("Account Factory   :", cfg.factory);
        console.log("ECDSA Validator   :", cfg.ecdsaValidator);
        console.log("Paymaster         :", cfg.paymaster);

        vm.startBroadcast(signerKey);

        bytes memory initData = abi.encode(signerAddress);
        uint256 salt = 42;
        address account = QuantumSafeAccountFactory(cfg.factory).getAddress(cfg.ecdsaValidator, initData, salt);
        console.log("Smart Account     :", account);

        UserOperation memory userOp = _buildUserOp(cfg, account, signerAddress, initData, salt);

        bytes32 userOpHash = EntryPoint(payable(cfg.entryPoint)).getUserOpHash(userOp);
        {
            (uint8 v, bytes32 r, bytes32 s) = vm.sign(signerKey, userOpHash);
            userOp.signature = abi.encodePacked(r, s, v);
        }

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;

        EntryPoint(payable(cfg.entryPoint)).handleOps(ops, payable(signerAddress));

        console.log("UserOp successfully executed on QMS Testnet!");
        console.log("UserOp Hash:", vm.toString(userOpHash));

        vm.stopBroadcast();
    }

    function _loadConfig() internal returns (Config memory cfg) {
        cfg.entryPoint = vm.envOr("ENTRYPOINT_ADDRESS", address(0));
        cfg.factory = vm.envOr("FACTORY_ADDRESS", address(0));
        cfg.ecdsaValidator = vm.envOr("ECDSA_VALIDATOR_ADDRESS", address(0));
        cfg.paymaster = vm.envOr("PAYMASTER_ADDRESS", address(0));

        if (cfg.entryPoint == address(0)) {
            string memory json = vm.readFile("deployed_addresses.json");
            cfg.entryPoint = vm.parseJsonAddress(json, ".entryPoint");
            cfg.factory = vm.parseJsonAddress(json, ".accountFactory");
            cfg.ecdsaValidator = vm.parseJsonAddress(json, ".ecdsaValidator");
            cfg.paymaster = vm.parseJsonAddress(json, ".basicPaymaster");
        }
    }

    function _buildUserOp(
        Config memory cfg,
        address account,
        address signerAddress,
        bytes memory initData,
        uint256 salt
    ) internal view returns (UserOperation memory userOp) {
        bytes memory initCode = "";
        if (account.code.length == 0) {
            initCode = abi.encodePacked(
                cfg.factory,
                abi.encodeWithSelector(
                    QuantumSafeAccountFactory.createAccount.selector,
                    cfg.ecdsaValidator,
                    initData,
                    salt
                )
            );
        }

        userOp.sender = account;
        userOp.nonce = EntryPoint(payable(cfg.entryPoint)).getNonce(account, 0);
        userOp.initCode = initCode;
        userOp.callData = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            signerAddress,
            0,
            hex""
        );
        userOp.callGasLimit = 120000;
        userOp.verificationGasLimit = 200000;
        userOp.preVerificationGas = 60000;
        userOp.maxFeePerGas = 1 gwei;
        userOp.maxPriorityFeePerGas = 1 gwei;
        userOp.paymasterAndData = abi.encodePacked(cfg.paymaster);
    }
}
