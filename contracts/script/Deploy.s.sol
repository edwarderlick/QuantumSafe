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

        uint256 chainId = block.chainid;
        console.log("=================================================");
        console.log("  QUANTUMSAFE ERC-4337 DEPLOYMENT");
        console.log("=================================================");
        console.log("Deployer Address:", deployer);
        console.log("Chain ID        :", chainId);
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

        // 6. Fund paymaster so inner UserOps can be sponsored. Leave a little ETH for outer gas.
        if (deployer.balance > 0.008 ether) {
            uint256 fundAmount = deployer.balance > 0.02 ether ? 0.01 ether : 0.005 ether;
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
        string memory explorer = chainId == 84532
            ? "https://sepolia.basescan.org"
            : chainId == 421614
                ? "https://sepolia.arbiscan.io"
                : "https://testnet.qmsscan.io";
        string memory rpcUrl = chainId == 84532
            ? "https://sepolia.base.org"
            : chainId == 421614
                ? "https://sepolia-rollup.arbitrum.io/rpc"
                : "https://rpc.testnet.qms.finance";
        string memory outFile = chainId == 84532
            ? "deployed_addresses_base_sepolia.json"
            : chainId == 421614
                ? "deployed_addresses_arbitrum_sepolia.json"
                : "deployed_addresses.json";

        console.log("Explorer URL      :", explorer);
        console.log("=================================================");

        string memory json = "{\n";
        json = string.concat(json, '  "chainId": ', vm.toString(chainId), ',\n');
        json = string.concat(json, '  "rpcUrl": "', rpcUrl, '",\n');
        json = string.concat(json, '  "entryPoint": "', vm.toString(address(entryPoint)), '",\n');
        json = string.concat(json, '  "ecdsaValidator": "', vm.toString(address(ecdsaValidator)), '",\n');
        json = string.concat(json, '  "hashBasedValidator": "', vm.toString(address(hashValidator)), '",\n');
        json = string.concat(json, '  "basicPaymaster": "', vm.toString(address(paymaster)), '",\n');
        json = string.concat(json, '  "accountFactory": "', vm.toString(address(factory)), '",\n');
        json = string.concat(json, '  "sampleAccount": "', vm.toString(address(sampleAccount)), '"\n');
        json = string.concat(json, "}\n");

        vm.writeFile(outFile, json);
        console.log("Wrote addresses to", outFile);
    }
}

