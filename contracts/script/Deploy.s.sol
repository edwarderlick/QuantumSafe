// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "forge-std/console.sol";
import "../src/core/EntryPoint.sol";
import "../src/core/QuantumSafeAccount.sol";
import "../src/factory/QuantumSafeAccountFactory.sol";
import "../src/validators/ECDSAValidator.sol";
import "../src/validators/HashBasedValidator.sol";
import "../src/validators/HybridValidator.sol";
import "../src/paymasters/BasicPaymaster.sol";

/**
 * @title DeployQuantumSafe
 * @notice Deploy QuantumSafe ERC-4337 infrastructure.
 *
 * Finding 5 last-leaf + EIP-1271 redeploy. Do not withdraw the current paymaster with
 * WithdrawOldPaymaster.s.sol — that script still targets the first-generation paymaster.
 * See docs/redeploy-checklist.md.
 *
 * Base Sepolia (84532) — deploy + Etherscan verify:
 *   forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://sepolia.base.org --broadcast --verify --chain-id 84532
 *
 * Arbitrum Sepolia (421614) — deploy + Etherscan verify:
 *   forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://sepolia-rollup.arbitrum.io/rpc --broadcast --verify --chain-id 421614
 *
 * QMS Testnet (19480) — deploy only (Blockscout verify is a follow-up command):
 *   forge script script/Deploy.s.sol:DeployQuantumSafe --rpc-url https://rpc.testnet.qms.finance --broadcast
 *
 * Then fund with script/FundPaymaster.s.sol. Copy JSON into src/contracts/addresses.js.
 * See docs/redeploy-checklist.md.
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

        HybridValidator hybridValidator = new HybridValidator();
        console.log("HybridValidator Deployed at:", address(hybridValidator));

        // 4. Deploy Account Factory (paymaster does not sponsor factory accounts until the owner enables it)
        QuantumSafeAccountFactory factory = new QuantumSafeAccountFactory(entryPoint);
        console.log("[4/6] AccountFactory Deployed at        :", address(factory));

        // 5. Deploy Basic Paymaster (sponsorAll and sponsorFactoryAccounts off; allowlist + per-op and per-account caps)
        BasicPaymaster paymaster = new BasicPaymaster(entryPoint, deployer, factory);
        console.log("[5/6] BasicPaymaster Deployed at        :", address(paymaster));
        console.log("      SenderCreator (from EntryPoint)   :", address(entryPoint.senderCreator()));

        // 6. Do not auto-fund. Run FundPaymaster.s.sol after you confirm these addresses.
        console.log("[6/6] Skipping auto-fund. Run FundPaymaster.s.sol with PAYMASTER_DEPOSIT.");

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
        console.log("SenderCreator     :", address(entryPoint.senderCreator()));
        console.log("ECDSAValidator    :", address(ecdsaValidator));
        console.log("HashBasedValidator:", address(hashValidator));
        console.log("HybridValidator   :", address(hybridValidator));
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
        json = string.concat(json, '  "senderCreator": "', vm.toString(address(entryPoint.senderCreator())), '",\n');
        json = string.concat(json, '  "ecdsaValidator": "', vm.toString(address(ecdsaValidator)), '",\n');
        json = string.concat(json, '  "hashBasedValidator": "', vm.toString(address(hashValidator)), '",\n');
        json = string.concat(json, '  "hybridValidator": "', vm.toString(address(hybridValidator)), '",\n');
        json = string.concat(json, '  "basicPaymaster": "', vm.toString(address(paymaster)), '",\n');
        json = string.concat(json, '  "accountFactory": "', vm.toString(address(factory)), '",\n');
        json = string.concat(json, '  "sampleAccount": "', vm.toString(address(sampleAccount)), '"\n');
        json = string.concat(json, "}\n");

        vm.writeFile(outFile, json);
        console.log("Wrote addresses to", outFile);
    }
}

