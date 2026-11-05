// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/core/EntryPoint.sol";
import "../src/core/QuantumSafeAccount.sol";
import "../src/factory/QuantumSafeAccountFactory.sol";
import "../src/validators/ECDSAValidator.sol";
import "../src/validators/HashBasedValidator.sol";
import "../src/paymasters/BasicPaymaster.sol";
import "../src/interfaces/UserOperation.sol";

contract MockTarget {
    uint256 public count;
    event TargetCalled(address sender, uint256 value, uint256 newCount);

    function increment() external payable {
        count++;
        emit TargetCalled(msg.sender, msg.value, count);
    }
}

contract QuantumSafeTest is Test {
    using UserOperationLib for UserOperation;

    EntryPoint public entryPoint;
    QuantumSafeAccountFactory public factory;
    ECDSAValidator public ecdsaValidator;
    HashBasedValidator public hashValidator;
    BasicPaymaster public paymaster;
    MockTarget public target;

    uint256 internal ownerPrivateKey;
    address internal ownerAddress;

    address payable internal beneficiary;

    function setUp() public {
        ownerPrivateKey = 0xa11ce;
        ownerAddress = vm.addr(ownerPrivateKey);
        beneficiary = payable(makeAddr("beneficiary"));

        entryPoint = new EntryPoint();
        factory = new QuantumSafeAccountFactory(entryPoint);
        ecdsaValidator = new ECDSAValidator();
        hashValidator = new HashBasedValidator();
        paymaster = new BasicPaymaster(entryPoint, address(this));
        target = new MockTarget();

        // Fund paymaster deposit on entryPoint
        vm.deal(address(this), 100 ether);
        paymaster.deposit{value: 10 ether}();
    }

    function test_AccountDeployment() public {
        bytes memory initData = abi.encode(ownerAddress);
        uint256 salt = 12345;

        address predicted = factory.getAddress(address(ecdsaValidator), initData, salt);
        QuantumSafeAccount account = factory.createAccount(address(ecdsaValidator), initData, salt);

        assertEq(address(account), predicted);
        assertEq(account.activeValidator(), address(ecdsaValidator));
        assertEq(ecdsaValidator.owners(address(account)), ownerAddress);
    }

    function test_UserOpWithECDSAValidator() public {
        bytes memory initData = abi.encode(ownerAddress);
        uint256 salt = 1;
        QuantumSafeAccount account = factory.createAccount(address(ecdsaValidator), initData, salt);

        bytes memory execCallData = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            address(target),
            0,
            abi.encodeWithSelector(MockTarget.increment.selector)
        );

        UserOperation memory userOp;
        userOp.sender = address(account);
        userOp.nonce = entryPoint.getNonce(address(account), 0);
        userOp.initCode = "";
        userOp.callData = execCallData;
        userOp.callGasLimit = 100000;
        userOp.verificationGasLimit = 150000;
        userOp.preVerificationGas = 50000;
        userOp.maxFeePerGas = 1 gwei;
        userOp.maxPriorityFeePerGas = 1 gwei;
        userOp.paymasterAndData = abi.encodePacked(address(paymaster));

        bytes32 userOpHash = entryPoint.getUserOpHash(userOp);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerPrivateKey, userOpHash);
        userOp.signature = abi.encodePacked(r, s, v);

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;

        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 1, "MockTarget count should be 1");
    }

    function test_UserOpWithHashBasedValidator() public {
        bytes32[67] memory seeds;
        for (uint256 i = 0; i < 67; i++) {
            seeds[i] = keccak256(abi.encodePacked("pq_seed", i));
        }

        bytes32 pkRoot = hashValidator.computePublicKeyRoot(seeds);
        bytes memory initData = abi.encode(pkRoot);
        uint256 salt = 2;

        QuantumSafeAccount account = factory.createAccount(address(hashValidator), initData, salt);
        assertEq(account.activeValidator(), address(hashValidator));
        assertEq(hashValidator.pqPublicKeys(address(account)), pkRoot);

        bytes memory execCallData = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            address(target),
            0,
            abi.encodeWithSelector(MockTarget.increment.selector)
        );

        UserOperation memory userOp;
        userOp.sender = address(account);
        userOp.nonce = entryPoint.getNonce(address(account), 0);
        userOp.initCode = "";
        userOp.callData = execCallData;
        userOp.callGasLimit = 100000;
        userOp.verificationGasLimit = 350000;
        userOp.preVerificationGas = 50000;
        userOp.maxFeePerGas = 1 gwei;
        userOp.maxPriorityFeePerGas = 1 gwei;
        userOp.paymasterAndData = abi.encodePacked(address(paymaster));

        bytes32 userOpHash = entryPoint.getUserOpHash(userOp);

        uint8[67] memory digits = hashValidator.computeDigits(userOpHash);
        bytes32[67] memory sigLeaves;
        for (uint256 i = 0; i < 67; i++) {
            bytes32 cur = seeds[i];
            for (uint8 s = 0; s < digits[i]; s++) {
                cur = keccak256(abi.encodePacked(cur, uint8(i)));
            }
            sigLeaves[i] = cur;
        }

        userOp.signature = abi.encode(sigLeaves);

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;

        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 1, "Target incremented with post-quantum signature");
        assertEq(hashValidator.isLeafUsed(address(account), 0), true, "Leaf 0 marked used");
    }

    function test_HashBasedOneTimeEnforcement_ReplayFails() public {
        bytes32[67] memory seeds;
        for (uint256 i = 0; i < 67; i++) {
            seeds[i] = keccak256(abi.encodePacked("replay_seed", i));
        }

        bytes32 pkRoot = hashValidator.computePublicKeyRoot(seeds);
        bytes memory initData = abi.encode(pkRoot);
        QuantumSafeAccount account = factory.createAccount(address(hashValidator), initData, 777);

        bytes memory execCallData = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            address(target),
            0,
            abi.encodeWithSelector(MockTarget.increment.selector)
        );

        // Op 1: First usage succeeds
        UserOperation memory op1;
        op1.sender = address(account);
        op1.nonce = entryPoint.getNonce(address(account), 0);
        op1.callData = execCallData;
        op1.callGasLimit = 100000;
        op1.verificationGasLimit = 350000;
        op1.preVerificationGas = 50000;
        op1.maxFeePerGas = 1 gwei;
        op1.maxPriorityFeePerGas = 1 gwei;
        op1.paymasterAndData = abi.encodePacked(address(paymaster));

        bytes32 op1Hash = entryPoint.getUserOpHash(op1);
        uint8[67] memory digits1 = hashValidator.computeDigits(op1Hash);
        bytes32[67] memory sigLeaves1;
        for (uint256 i = 0; i < 67; i++) {
            bytes32 cur = seeds[i];
            for (uint8 s = 0; s < digits1[i]; s++) {
                cur = keccak256(abi.encodePacked(cur, uint8(i)));
            }
            sigLeaves1[i] = cur;
        }
        op1.signature = abi.encode(sigLeaves1);

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op1;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 1, "First op succeeds");

        // Op 2: Attempting to use the SAME one-time key for a second UserOp must FAIL
        UserOperation memory op2;
        op2.sender = address(account);
        op2.nonce = entryPoint.getNonce(address(account), 0);
        op2.callData = execCallData;
        op2.callGasLimit = 100000;
        op2.verificationGasLimit = 350000;
        op2.preVerificationGas = 50000;
        op2.maxFeePerGas = 1 gwei;
        op2.maxPriorityFeePerGas = 1 gwei;
        op2.paymasterAndData = abi.encodePacked(address(paymaster));

        bytes32 op2Hash = entryPoint.getUserOpHash(op2);
        uint8[67] memory digits2 = hashValidator.computeDigits(op2Hash);
        bytes32[67] memory sigLeaves2;
        for (uint256 i = 0; i < 67; i++) {
            bytes32 cur = seeds[i];
            for (uint8 s = 0; s < digits2[i]; s++) {
                cur = keccak256(abi.encodePacked(cur, uint8(i)));
            }
            sigLeaves2[i] = cur;
        }
        op2.signature = abi.encode(sigLeaves2);

        ops[0] = op2;
        vm.expectRevert("EntryPoint: account validation failed");
        entryPoint.handleOps(ops, beneficiary);
    }

    function _getTreeSeed(uint256 leafIndex, uint256 digitIndex) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked("tree_seed", leafIndex, digitIndex));
    }

    function _signOtsLeaf(uint256 leafIndex, bytes32 opHash) internal view returns (bytes32[67] memory sigLeaves) {
        uint8[67] memory digits = hashValidator.computeDigits(opHash);
        for (uint256 i = 0; i < 67; i++) {
            bytes32 cur = _getTreeSeed(leafIndex, i);
            for (uint8 s = 0; s < digits[i]; s++) {
                cur = keccak256(abi.encodePacked(cur, uint8(i)));
            }
            sigLeaves[i] = cur;
        }
    }

    function test_HashBasedMerkleTreeBatch() public {
        bytes32[16] memory otsRoots;

        for (uint256 k = 0; k < 16; k++) {
            bytes32[67] memory seeds;
            for (uint256 i = 0; i < 67; i++) {
                seeds[i] = _getTreeSeed(k, i);
            }
            otsRoots[k] = hashValidator.computePublicKeyRoot(seeds);
        }

        bytes32 merkleRoot = hashValidator.computeMerkleRoot(otsRoots);
        bytes memory initData = abi.encode(merkleRoot);
        QuantumSafeAccount account = factory.createAccount(address(hashValidator), initData, 888);

        assertEq(hashValidator.pqPublicKeys(address(account)), merkleRoot);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 16, "Starts with 16 signatures");

        // Sign and execute UserOp with leaf 0
        bytes memory execCallData = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            address(target),
            0,
            abi.encodeWithSelector(MockTarget.increment.selector)
        );

        UserOperation memory userOp;
        userOp.sender = address(account);
        userOp.nonce = entryPoint.getNonce(address(account), 0);
        userOp.callData = execCallData;
        userOp.callGasLimit = 100000;
        userOp.verificationGasLimit = 350000;
        userOp.preVerificationGas = 50000;
        userOp.maxFeePerGas = 1 gwei;
        userOp.maxPriorityFeePerGas = 1 gwei;
        userOp.paymasterAndData = abi.encodePacked(address(paymaster));

        bytes32 opHash = entryPoint.getUserOpHash(userOp);
        bytes32[67] memory sigLeaves0 = _signOtsLeaf(0, opHash);
        bytes32[4] memory proof0 = hashValidator.getMerkleProof(otsRoots, 0);

        // Encode: uint256 leafIndex (0) + bytes32[67] sigLeaves + bytes32[4] proof
        userOp.signature = abi.encodePacked(uint256(0), sigLeaves0, proof0);

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;

        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 1, "UserOp with Merkle W-OTS+ executed");
        assertEq(hashValidator.isLeafUsed(address(account), 0), true, "Leaf 0 marked used");
        assertEq(hashValidator.isLeafUsed(address(account), 1), false, "Leaf 1 still unused");
        assertEq(hashValidator.getRemainingSignatures(address(account)), 15, "Remaining decreased to 15");

        // Attempting to reuse leaf 0 MUST fail
        userOp.nonce = entryPoint.getNonce(address(account), 0);
        bytes32 opHash2 = entryPoint.getUserOpHash(userOp);
        bytes32[67] memory sigLeaves0_retry = _signOtsLeaf(0, opHash2);
        userOp.signature = abi.encodePacked(uint256(0), sigLeaves0_retry, proof0);
        ops[0] = userOp;

        vm.expectRevert("EntryPoint: account validation failed");
        entryPoint.handleOps(ops, beneficiary);

        // Using leaf 1 succeeds!
        userOp.nonce = entryPoint.getNonce(address(account), 0);
        bytes32 opHash3 = entryPoint.getUserOpHash(userOp);
        bytes32[67] memory sigLeaves1 = _signOtsLeaf(1, opHash3);
        bytes32[4] memory proof1 = hashValidator.getMerkleProof(otsRoots, 1);
        userOp.signature = abi.encodePacked(uint256(1), sigLeaves1, proof1);
        ops[0] = userOp;

        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 2, "Leaf 1 successfully executed");
        assertEq(hashValidator.isLeafUsed(address(account), 1), true, "Leaf 1 marked used");
        assertEq(hashValidator.getRemainingSignatures(address(account)), 14, "Remaining decreased to 14");
    }

    function test_HashBasedKeyReseed() public {
        bytes32 initialRoot = keccak256("batch_1");
        QuantumSafeAccount account = factory.createAccount(address(hashValidator), abi.encode(initialRoot), 9999);

        assertEq(hashValidator.pqPublicKeys(address(account)), initialRoot);
        assertEq(hashValidator.currentEpoch(address(account)), 1);

        // Account reseeds / rotates key batch to batch_2
        bytes32 newRoot = keccak256("batch_2");
        vm.prank(address(account));
        hashValidator.rotateKey(newRoot);

        assertEq(hashValidator.pqPublicKeys(address(account)), newRoot);
        assertEq(hashValidator.currentEpoch(address(account)), 2);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 16, "Fresh batch has 16 signatures");
    }

    function test_SwitchValidator() public {
        bytes memory ecdsaInit = abi.encode(ownerAddress);
        QuantumSafeAccount account = factory.createAccount(address(ecdsaValidator), ecdsaInit, 999);
        assertEq(account.activeValidator(), address(ecdsaValidator));

        bytes32[67] memory seeds;
        for (uint256 i = 0; i < 67; i++) {
            seeds[i] = keccak256(abi.encodePacked("switch_seed", i));
        }
        bytes32 newPqRoot = hashValidator.computePublicKeyRoot(seeds);
        bytes memory pqInit = abi.encode(newPqRoot);

        bytes memory switchCallData = abi.encodeWithSelector(
            QuantumSafeAccount.setValidator.selector,
            address(hashValidator),
            pqInit
        );

        UserOperation memory userOp;
        userOp.sender = address(account);
        userOp.nonce = entryPoint.getNonce(address(account), 0);
        userOp.initCode = "";
        userOp.callData = switchCallData;
        userOp.callGasLimit = 150000;
        userOp.verificationGasLimit = 150000;
        userOp.preVerificationGas = 50000;
        userOp.maxFeePerGas = 1 gwei;
        userOp.maxPriorityFeePerGas = 1 gwei;
        userOp.paymasterAndData = abi.encodePacked(address(paymaster));

        bytes32 opHash = entryPoint.getUserOpHash(userOp);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerPrivateKey, opHash);
        userOp.signature = abi.encodePacked(r, s, v);

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;

        entryPoint.handleOps(ops, beneficiary);

        assertEq(account.activeValidator(), address(hashValidator));
        assertEq(hashValidator.pqPublicKeys(address(account)), newPqRoot);
    }

    function test_Attack_DirectCallGriefingFails() public {
        bytes32[67] memory seeds;
        for (uint256 i = 0; i < 67; i++) {
            seeds[i] = keccak256(abi.encodePacked("grief_seed", i));
        }
        bytes32 pkRoot = hashValidator.computePublicKeyRoot(seeds);
        QuantumSafeAccount account = factory.createAccount(address(hashValidator), abi.encode(pkRoot), 1111);

        bytes32 dummyHash = keccak256("dummy_userop_hash");
        bytes32[67] memory sigLeaves;
        bytes memory sig = abi.encode(sigLeaves);

        address attacker = makeAddr("attacker");
        vm.prank(attacker);
        vm.expectRevert("HashBasedValidator: caller must be account");
        hashValidator.validateSignature(address(account), dummyHash, sig);
    }

    function test_Attack_TamperedNextCommitmentFails() public {
        bytes32[16] memory otsRoots;
        for (uint256 k = 0; k < 16; k++) {
            bytes32[67] memory seeds;
            for (uint256 i = 0; i < 67; i++) {
                seeds[i] = _getTreeSeed(k, i);
            }
            otsRoots[k] = hashValidator.computePublicKeyRoot(seeds);
        }

        bytes32 merkleRoot = hashValidator.computeMerkleRoot(otsRoots);
        QuantumSafeAccount account = factory.createAccount(address(hashValidator), abi.encode(merkleRoot), 2222);

        UserOperation memory userOp;
        userOp.sender = address(account);
        userOp.nonce = entryPoint.getNonce(address(account), 0);
        userOp.callData = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            address(target),
            0,
            abi.encodeWithSelector(MockTarget.increment.selector)
        );
        userOp.callGasLimit = 100000;
        userOp.verificationGasLimit = 350000;
        userOp.preVerificationGas = 50000;
        userOp.maxFeePerGas = 1 gwei;
        userOp.maxPriorityFeePerGas = 1 gwei;
        userOp.paymasterAndData = abi.encodePacked(address(paymaster));

        bytes32 opHash = entryPoint.getUserOpHash(userOp);

        // Signer legitimately signs message for leaf 0 WITHOUT nextCommitment
        bytes32[67] memory sigLeaves0 = _signOtsLeaf(0, opHash);
        bytes32[4] memory proof0 = hashValidator.getMerkleProof(otsRoots, 0);

        // Attacker intercepts UserOp in mempool and appends an evil nextKeyCommitment!
        bytes32 evilRoot = keccak256("attacker_evil_root");
        userOp.signature = abi.encodePacked(uint256(0), sigLeaves0, proof0, evilRoot);

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;

        // EntryPoint must REVERT because nextCommitment is bound to digest and doesn't match sigLeaves
        vm.expectRevert("EntryPoint: account validation failed");
        entryPoint.handleOps(ops, beneficiary);

        // Verify account key was NOT hijacked
        assertEq(hashValidator.pqPublicKeys(address(account)), merkleRoot, "Root was not hijacked");
    }

    function test_AtomicKeyRotation_SucceedsWithSignedCommitment() public {
        bytes32[16] memory otsRoots;
        for (uint256 k = 0; k < 16; k++) {
            bytes32[67] memory seeds;
            for (uint256 i = 0; i < 67; i++) {
                seeds[i] = _getTreeSeed(k, i);
            }
            otsRoots[k] = hashValidator.computePublicKeyRoot(seeds);
        }

        bytes32 merkleRoot = hashValidator.computeMerkleRoot(otsRoots);
        QuantumSafeAccount account = factory.createAccount(address(hashValidator), abi.encode(merkleRoot), 3333);

        UserOperation memory userOp;
        userOp.sender = address(account);
        userOp.nonce = entryPoint.getNonce(address(account), 0);
        userOp.callData = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            address(target),
            0,
            abi.encodeWithSelector(MockTarget.increment.selector)
        );
        userOp.callGasLimit = 100000;
        userOp.verificationGasLimit = 350000;
        userOp.preVerificationGas = 50000;
        userOp.maxFeePerGas = 1 gwei;
        userOp.maxPriorityFeePerGas = 1 gwei;
        userOp.paymasterAndData = abi.encodePacked(address(paymaster));

        bytes32 opHash = entryPoint.getUserOpHash(userOp);
        bytes32 nextBatchRoot = keccak256("legitimate_batch_2_root");

        // Legitimate signer binds nextCommitment into the signed digest!
        bytes32 signedDigest = keccak256(abi.encode(opHash, nextBatchRoot));
        bytes32[67] memory sigLeaves0 = _signOtsLeaf(0, signedDigest);
        bytes32[4] memory proof0 = hashValidator.getMerkleProof(otsRoots, 0);

        userOp.signature = abi.encodePacked(uint256(0), sigLeaves0, proof0, nextBatchRoot);

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;

        entryPoint.handleOps(ops, beneficiary);

        assertEq(target.count(), 1, "UserOp executed");
        assertEq(hashValidator.pqPublicKeys(address(account)), nextBatchRoot, "Root atomically rotated to batch 2");
        assertEq(hashValidator.currentEpoch(address(account)), 2, "Epoch advanced to 2");
        assertEq(hashValidator.getRemainingSignatures(address(account)), 16, "Fresh batch has 16 signatures");
    }
}
