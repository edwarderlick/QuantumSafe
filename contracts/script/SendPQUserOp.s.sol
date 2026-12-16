// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "forge-std/console.sol";
import "../src/core/EntryPoint.sol";
import "../src/core/QuantumSafeAccount.sol";
import "../src/factory/QuantumSafeAccountFactory.sol";
import "../src/validators/HashBasedValidator.sol";
import "../src/paymasters/BasicPaymaster.sol";
import "../src/interfaces/UserOperation.sol";

/**
 * @title SendPQUserOp
 * @notice Broadcasts a real sponsored UserOperation with a Winternitz OTS Merkle Tree signature on QMS Testnet.
 */
contract SendPQUserOp is Script {
    using UserOperationLib for UserOperation;

    function _getTreeSeed(uint256 leafIndex, uint256 digitIndex) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked("live_pq_tree_seed", leafIndex, digitIndex));
    }

    function _signOtsLeaf(
        HashBasedValidator hashValidator,
        uint256 leafIndex,
        bytes32 messageHash
    ) internal pure returns (bytes32[67] memory sigLeaves) {
        uint8[67] memory digits = hashValidator.computeDigits(messageHash);
        for (uint256 i = 0; i < 67; i++) {
            bytes32 cur = _getTreeSeed(leafIndex, i);
            for (uint8 s = 0; s < digits[i]; s++) {
                cur = keccak256(abi.encodePacked(cur, uint8(i)));
            }
            sigLeaves[i] = cur;
        }
    }

    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);

        string memory json = vm.readFile("deployed_addresses.json");
        address entryPointAddr = vm.parseJsonAddress(json, ".entryPoint");
        address factoryAddr = vm.parseJsonAddress(json, ".accountFactory");
        address hashValidatorAddr = vm.parseJsonAddress(json, ".hashBasedValidator");
        address paymasterAddr = vm.parseJsonAddress(json, ".basicPaymaster");

        EntryPoint entryPoint = EntryPoint(payable(entryPointAddr));
        QuantumSafeAccountFactory factory = QuantumSafeAccountFactory(factoryAddr);
        HashBasedValidator hashValidator = HashBasedValidator(hashValidatorAddr);

        console.log("=================================================");
        console.log("  BROADCASTING REAL PQ USEROP ON QMS TESTNET     ");
        console.log("=================================================");
        console.log("Deployer Address :", deployer);
        console.log("EntryPoint       :", entryPointAddr);
        console.log("HashValidator    :", hashValidatorAddr);
        console.log("Paymaster        :", paymasterAddr);

        vm.startBroadcast(deployerKey);

        // 1. Generate 16 OTS key roots and the Merkle root
        bytes32[16] memory otsRoots;
        for (uint256 k = 0; k < 16; k++) {
            bytes32[67] memory seeds;
            for (uint256 i = 0; i < 67; i++) {
                seeds[i] = _getTreeSeed(k, i);
            }
            otsRoots[k] = hashValidator.computePublicKeyRoot(seeds);
        }
        bytes32 merkleRoot = hashValidator.computeMerkleRoot(otsRoots);
        console.log("PQ 16-Leaf Merkle Root:", vm.toString(merkleRoot));

        // 2. Deploy or get PQ smart account
        bytes memory initData = abi.encode(merkleRoot);
        uint256 salt = 777;
        address accountAddr = factory.getAddress(hashValidatorAddr, initData, salt);
        console.log("Target Smart Account  :", accountAddr);

        bytes memory initCode = "";
        if (accountAddr.code.length == 0) {
            initCode = abi.encodePacked(
                factoryAddr,
                abi.encodeWithSelector(QuantumSafeAccountFactory.createAccount.selector, hashValidatorAddr, initData, salt)
            );
        }

        // 3. Assemble UserOp (call self or dummy execution)
        bytes memory callData = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            deployer,
            0,
            hex""
        );

        UserOperation memory userOp;
        userOp.sender = accountAddr;
        userOp.nonce = entryPoint.getNonce(accountAddr, 0);
        userOp.initCode = initCode;
        userOp.callData = callData;
        userOp.callGasLimit = 150000;
        userOp.verificationGasLimit = 400000;
        userOp.preVerificationGas = 80000;
        userOp.maxFeePerGas = 1 gwei;
        userOp.maxPriorityFeePerGas = 1 gwei;
        userOp.paymasterAndData = abi.encodePacked(paymasterAddr);

        bytes32 opHash = entryPoint.getUserOpHash(userOp);
        console.log("Computed UserOp Hash  :", vm.toString(opHash));

        // 4. Sign with Winternitz OTS Leaf 0
        bytes32[67] memory sigLeaves0 = _signOtsLeaf(hashValidator, 0, opHash);
        bytes32[4] memory proof0 = hashValidator.getMerkleProof(otsRoots, 0);

        userOp.signature = abi.encodePacked(uint256(0), sigLeaves0, proof0);

        // 5. Submit via handleOps
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;

        entryPoint.handleOps(ops, payable(deployer));

        vm.stopBroadcast();

        console.log("=================================================");
        console.log("  PQ USEROP SUCCESSFULLY MINED ON QMS TESTNET!   ");
        console.log("=================================================");
        console.log("Remaining Signatures on-chain:", hashValidator.getRemainingSignatures(accountAddr));
        console.log("Leaf 0 Consumed on-chain     :", hashValidator.isLeafUsed(accountAddr, 0));
    }
}

