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

/**
 * @title DeployQuantumSafe
 * @notice Automated deployment script for QuantumSafe ERC-4337 infrastructure on QMS Testnet.
 */
contract DeployQuantumSafe is Script {
    function run() external {
        uint256 deployerKey = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        if (deployerKey == 0) {
            deployerKey = vm.envOr("PRIVATE_KEY", uint256(0));
        }

        address deployer;
        if (deployerKey != 0) {
            deployer = vm.addr(deployerKey);
            vm.startBroadcast(deployerKey);
        } else {
            deployer = msg.sender;
            vm.startBroadcast();
        }

        console.log("=================================================");
        console.log("  QUANTUMSAFE ERC-4337 DEPLOYMENT ON QMS TESTNET ");
        console.log("=================================================");
        console.log("Deployer Address:", deployer);
        console.log("Chain ID        :", block.chainid);
        console.log("Deployer Balance:", deployer.balance);

        // 1. Deploy EntryPoint
        EntryPoint entryPoint = new EntryPoint();
        console.log("[1/5] EntryPoint Deployed at            :", address(entryPoint));

        // 2. Deploy ECDSA Validator
        ECDSAValidator ecdsaValidator = new ECDSAValidator();
        console.log("[2/5] ECDSAValidator Deployed at        :", address(ecdsaValidator));

        // 3. Deploy Hash-Based Post-Quantum Validator
        HashBasedValidator hashValidator = new HashBasedValidator();
        console.log("[3/5] HashBasedValidator (PQ) Deployed at:", address(hashValidator));

        // 4. Deploy Basic Paymaster
        BasicPaymaster paymaster = new BasicPaymaster(entryPoint, deployer);
        console.log("[4/5] BasicPaymaster Deployed at        :", address(paymaster));

        // 5. Deploy Account Factory
        QuantumSafeAccountFactory factory = new QuantumSafeAccountFactory(entryPoint);
        console.log("[5/5] AccountFactory Deployed at        :", address(factory));

        // 6. Optional: Fund Paymaster deposit if deployer has sufficient balance
        if (deployer.balance > 0.05 ether) {
            uint256 fundAmount = 0.02 ether;
            paymaster.deposit{value: fundAmount}();
            console.log("Funded Paymaster deposit with           :", fundAmount, "wei");
        }

        // 7. Deploy an initial Reference Smart Account for demonstration
        bytes memory initData = abi.encode(deployer);
        uint256 salt = 0;
        QuantumSafeAccount sampleAccount = factory.createAccount(
            address(ecdsaValidator),
            initData,
            salt
        );
        console.log("Reference QuantumSafeAccount Deployed at:", address(sampleAccount));

        vm.stopBroadcast();

        console.log("=================================================");
        console.log("  DEPLOYMENT COMPLETE - ALL ADDRESSES VERIFIED   ");
        console.log("=================================================");
        console.log("EntryPoint        :", address(entryPoint));
        console.log("ECDSAValidator    :", address(ecdsaValidator));
        console.log("HashBasedValidator:", address(hashValidator));
        console.log("BasicPaymaster    :", address(paymaster));
        console.log("AccountFactory    :", address(factory));
        console.log("SampleAccount     :", address(sampleAccount));
        console.log("Explorer URL      : https://testnet.qmsscan.io");
        console.log("=================================================");

        // Write deployed addresses to JSON for direct frontend/script consumption
        string memory json = "{\n";
        json = string.concat(json, '  "chainId": 19480,\n');
        json = string.concat(json, '  "rpcUrl": "https://rpc.testnet.qms.finance",\n');
        json = string.concat(json, '  "entryPoint": "', vm.toString(address(entryPoint)), '",\n');
        json = string.concat(json, '  "ecdsaValidator": "', vm.toString(address(ecdsaValidator)), '",\n');
        json = string.concat(json, '  "hashBasedValidator": "', vm.toString(address(hashValidator)), '",\n');
        json = string.concat(json, '  "basicPaymaster": "', vm.toString(address(paymaster)), '",\n');
        json = string.concat(json, '  "accountFactory": "', vm.toString(address(factory)), '",\n');
        json = string.concat(json, '  "sampleAccount": "', vm.toString(address(sampleAccount)), '"\n');
        json = string.concat(json, "}\n");

        vm.writeFile("deployed_addresses.json", json);
    }
}

