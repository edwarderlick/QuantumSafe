// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/core/EntryPoint.sol";
import "../src/core/QuantumSafeAccount.sol";
import "../src/factory/QuantumSafeAccountFactory.sol";
import "../src/validators/ECDSAValidator.sol";
import "../src/validators/HashBasedValidator.sol";
import "../src/validators/HybridValidator.sol";
import "../src/paymasters/BasicPaymaster.sol";
import "../src/core/SenderCreator.sol";
import "../src/interfaces/UserOperation.sol";

contract MockTarget {
    uint256 public count;
    event TargetCalled(address sender, uint256 value, uint256 newCount);

    function increment() external payable {
        count++;
        emit TargetCalled(msg.sender, msg.value, count);
    }
}

contract ReenterWithdraw {
    EntryPoint public ep;
    uint256 public hits;

    constructor(EntryPoint _ep) {
        ep = _ep;
    }

    function attack() external {
        ep.withdrawTo(payable(address(this)), 1 ether);
    }

    receive() external payable {
        hits++;
        if (hits == 1) {
            ep.withdrawTo(payable(address(this)), 1 ether);
        }
    }
}

contract ReenterHandleOps {
    EntryPoint public ep;

    constructor(EntryPoint _ep) {
        ep = _ep;
    }

    fallback() external payable {}
    receive() external payable {}

    function validateUserOp(
        UserOperation calldata,
        bytes32,
        uint256
    ) external returns (uint256) {
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0].sender = address(this);
        ep.handleOps(ops, payable(address(this)));
        return 0;
    }
}


contract BatchRevertingRecipient {
    receive() external payable { revert("batch recipient rejected"); }
}

contract BatchTestToken {
    mapping(address => uint256) public balanceOf;
    bool public returnFalse;
    bool public noReturn;
    function mint(address to, uint256 amount) external { balanceOf[to] += amount; }
    function setReturnFalse(bool value) external { returnFalse = value; }
    function setNoReturn(bool value) external { noReturn = value; }
    function transfer(address to, uint256 value) external returns (bool) {
        if (returnFalse) return false;
        require(balanceOf[msg.sender] >= value, "batch token balance low");
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
        if (noReturn) { assembly { return(0, 0) } }
        return true;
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
        paymaster = new BasicPaymaster(entryPoint, address(this), factory);
        target = new MockTarget();

        // Fund paymaster deposit on entryPoint
        vm.deal(address(this), 100 ether);
        paymaster.deposit{value: 10 ether}();
        // Existing tests use factory accounts with the paymaster.
        paymaster.setSponsorFactoryAccounts(true);
        paymaster.setAccountLimits(1 ether, 1000);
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
        assertEq(target.count(), 1, "UserOp with Merkle Winternitz OTS executed");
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

        bytes memory proposeCallData = abi.encodeWithSelector(
            QuantumSafeAccount.proposeValidatorSwitch.selector,
            address(hashValidator),
            pqInit
        );

        UserOperation memory userOp;
        userOp.sender = address(account);
        userOp.nonce = entryPoint.getNonce(address(account), 0);
        userOp.initCode = "";
        userOp.callData = proposeCallData;
        userOp.callGasLimit = 150000;
        userOp.verificationGasLimit = 150000;
        userOp.preVerificationGas = 50000;
        userOp.maxFeePerGas = 1 gwei;
        userOp.maxPriorityFeePerGas = 1 gwei;
        userOp.paymasterAndData = abi.encodePacked(address(paymaster));

        _signEcdsaOp(userOp);

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;
        entryPoint.handleOps(ops, beneficiary);

        (address pendingVal, bytes32 pendingHash, uint64 executeAfter) = account.pendingValidatorSwitch();
        assertEq(pendingVal, address(hashValidator));
        assertEq(pendingHash, keccak256(pqInit));
        assertEq(executeAfter, uint64(block.timestamp + 24 hours));
        assertEq(account.activeValidator(), address(ecdsaValidator), "validator must not switch before 24h");

        vm.warp(block.timestamp + 24 hours);

        bytes memory executeCallData = abi.encodeWithSelector(
            QuantumSafeAccount.executeValidatorSwitch.selector,
            address(hashValidator),
            pqInit
        );
        UserOperation memory execOp;
        execOp.sender = address(account);
        execOp.nonce = entryPoint.getNonce(address(account), 0);
        execOp.initCode = "";
        execOp.callData = executeCallData;
        execOp.callGasLimit = 200000;
        execOp.verificationGasLimit = 150000;
        execOp.preVerificationGas = 50000;
        execOp.maxFeePerGas = 1 gwei;
        execOp.maxPriorityFeePerGas = 1 gwei;
        execOp.paymasterAndData = abi.encodePacked(address(paymaster));
        _signEcdsaOp(execOp);

        ops[0] = execOp;
        entryPoint.handleOps(ops, beneficiary);

        assertEq(account.activeValidator(), address(hashValidator));
        assertEq(hashValidator.pqPublicKeys(address(account)), newPqRoot);
        (address clearedVal, , ) = account.pendingValidatorSwitch();
        assertEq(clearedVal, address(0), "pending switch should be cleared after execution");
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

    /// Finding 1: initCode must not let the EntryPoint call execute on a victim account.
    function test_Finding1_InitCodeCannotDrainAccount() public {
        QuantumSafeAccount victim = factory.createAccount(
            address(ecdsaValidator),
            abi.encode(ownerAddress),
            9001
        );
        vm.deal(address(victim), 0.5 ether);
        uint256 victimBal = address(victim).balance;

        address mallory = makeAddr("mallory");
        address alwaysApprove = makeAddr("alwaysApprove");
        // Returns 32 zero bytes from every call (validateUserOp looks like success).
        vm.etch(alwaysApprove, hex"60205ff3");

        bytes memory steal = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            mallory,
            0.5 ether,
            ""
        );

        UserOperation memory op;
        op.sender = alwaysApprove;
        op.nonce = 0;
        op.initCode = abi.encodePacked(address(victim), steal);
        op.callData = "";
        op.callGasLimit = 0;
        op.verificationGasLimit = 100000;
        op.preVerificationGas = 21000;
        op.maxFeePerGas = 1 gwei;
        op.maxPriorityFeePerGas = 1 gwei;

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;

        vm.expectRevert("EntryPoint: initCode must return sender");
        entryPoint.handleOps(ops, payable(mallory));

        assertEq(address(victim).balance, victimBal, "victim funds must stay");
        assertEq(mallory.balance, 0, "attacker must not receive funds");
    }

    /// Finding 1 variant: initCode must not let the EntryPoint call proposeValidatorSwitch.
    function test_Finding1_InitCodeCannotTakeOverAccount() public {
        QuantumSafeAccount victim = factory.createAccount(
            address(ecdsaValidator),
            abi.encode(ownerAddress),
            9002
        );
        address originalValidator = victim.activeValidator();

        address alwaysApprove = makeAddr("alwaysApprove2");
        vm.etch(alwaysApprove, hex"60205ff3");

        address evilValidator = makeAddr("evilValidator");
        bytes memory takeover = abi.encodeWithSelector(
            QuantumSafeAccount.proposeValidatorSwitch.selector,
            evilValidator,
            bytes("")
        );

        UserOperation memory op;
        op.sender = alwaysApprove;
        op.nonce = 0;
        op.initCode = abi.encodePacked(address(victim), takeover);
        op.verificationGasLimit = 100000;
        op.preVerificationGas = 21000;
        op.maxFeePerGas = 1 gwei;
        op.maxPriorityFeePerGas = 1 gwei;

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;

        vm.expectRevert("EntryPoint: initCode must return sender");
        entryPoint.handleOps(ops, payable(makeAddr("ben")));

        assertEq(victim.activeValidator(), originalValidator, "validator must not change");
        (address pendingVal, , ) = victim.pendingValidatorSwitch();
        assertEq(pendingVal, address(0), "pending switch must remain empty");
    }

    /// Finding 4: a random sender with a huge maxFeePerGas cannot empty the paymaster deposit.
    function test_Finding4_PaymasterDepositCannotBeDrained() public {
        uint256 depositBefore = paymaster.getDeposit();
        assertGt(depositBefore, 0);

        address mallory = makeAddr("malloryPm");
        address alwaysApprove = makeAddr("alwaysApprovePm");
        vm.etch(alwaysApprove, hex"60205ff3");

        UserOperation memory op;
        op.sender = alwaysApprove;
        op.nonce = 0;
        op.initCode = "";
        op.callData = "";
        op.callGasLimit = 0;
        op.verificationGasLimit = 0;
        op.preVerificationGas = 1;
        op.maxFeePerGas = depositBefore;
        op.maxPriorityFeePerGas = depositBefore;
        op.paymasterAndData = abi.encodePacked(address(paymaster));

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;

        vm.expectRevert("EntryPoint: paymaster validation failed");
        entryPoint.handleOps(ops, payable(mallory));

        assertEq(paymaster.getDeposit(), depositBefore, "paymaster deposit must stay");
        assertEq(entryPoint.balanceOf(mallory), 0, "attacker must not be credited");
    }

    /// An account that does not pay missing funds is rejected (the old OR-check was always true).
    function test_AccountMustActuallyPrefund() public {
        QuantumSafeAccount account = factory.createAccount(
            address(ecdsaValidator),
            abi.encode(ownerAddress),
            9003
        );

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
        userOp.verificationGasLimit = 150000;
        userOp.preVerificationGas = 50000;
        userOp.maxFeePerGas = 1 gwei;
        userOp.maxPriorityFeePerGas = 1 gwei;
        // No paymaster, no ETH on the account, no deposit.

        bytes32 userOpHash = entryPoint.getUserOpHash(userOp);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerPrivateKey, userOpHash);
        userOp.signature = abi.encodePacked(r, s, v);

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;

        vm.expectRevert("QuantumSafeAccount: failed to pay missing funds");
        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 0);
    }

    /// An always-approving contract that never pays is rejected after validateUserOp.
    function test_AlwaysApproveMustPrefund() public {
        address alwaysApprove = makeAddr("alwaysApprovePrefund");
        vm.etch(alwaysApprove, hex"60205ff3");

        UserOperation memory op;
        op.sender = alwaysApprove;
        op.nonce = 0;
        op.callGasLimit = 100000;
        op.verificationGasLimit = 50000;
        op.preVerificationGas = 21000;
        op.maxFeePerGas = 1 gwei;
        op.maxPriorityFeePerGas = 1 gwei;

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;

        vm.expectRevert("EntryPoint: insufficient deposit");
        entryPoint.handleOps(ops, beneficiary);
    }

    /// Finding 4: even a factory-made account cannot empty the deposit with a huge maxFeePerGas.
    function test_Finding4_FactoryAccountHugeFeeCannotDrain() public {
        uint256 depositBefore = paymaster.getDeposit();
        QuantumSafeAccount account = factory.createAccount(
            address(ecdsaValidator),
            abi.encode(ownerAddress),
            9004
        );

        UserOperation memory userOp;
        userOp.sender = address(account);
        userOp.nonce = entryPoint.getNonce(address(account), 0);
        userOp.callGasLimit = 0;
        userOp.verificationGasLimit = 0;
        userOp.preVerificationGas = 1;
        userOp.maxFeePerGas = depositBefore;
        userOp.maxPriorityFeePerGas = depositBefore;
        userOp.paymasterAndData = abi.encodePacked(address(paymaster));

        bytes32 userOpHash = entryPoint.getUserOpHash(userOp);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerPrivateKey, userOpHash);
        userOp.signature = abi.encodePacked(r, s, v);

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;

        vm.expectRevert("EntryPoint: paymaster validation failed");
        entryPoint.handleOps(ops, payable(makeAddr("malloryFee")));
        assertEq(paymaster.getDeposit(), depositBefore);
    }

    function test_EcdsaNativeTransfer() public {
        QuantumSafeAccount account = factory.createAccount(
            address(ecdsaValidator),
            abi.encode(ownerAddress),
            11
        );
        address recipient = makeAddr("ecdsaRecipient");
        vm.deal(address(account), 1 ether);

        UserOperation memory userOp;
        userOp.sender = address(account);
        userOp.nonce = entryPoint.getNonce(address(account), 0);
        userOp.callData = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            recipient,
            0.1 ether,
            ""
        );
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
        assertEq(recipient.balance, 0.1 ether);
        assertEq(address(account).balance, 0.9 ether);
    }

    function test_HashBasedNativeTransfer() public {
        bytes32[67] memory seeds;
        for (uint256 i = 0; i < 67; i++) {
            seeds[i] = keccak256(abi.encodePacked("xfer_seed", i));
        }
        bytes32 pkRoot = hashValidator.computePublicKeyRoot(seeds);
        QuantumSafeAccount account = factory.createAccount(address(hashValidator), abi.encode(pkRoot), 12);
        address recipient = makeAddr("pqRecipient");
        vm.deal(address(account), 1 ether);

        UserOperation memory userOp;
        userOp.sender = address(account);
        userOp.nonce = entryPoint.getNonce(address(account), 0);
        userOp.callData = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            recipient,
            0.1 ether,
            ""
        );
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
            for (uint8 step = 0; step < digits[i]; step++) {
                cur = keccak256(abi.encodePacked(cur, uint8(i)));
            }
            sigLeaves[i] = cur;
        }
        userOp.signature = abi.encode(sigLeaves);

        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(recipient.balance, 0.1 ether);
        assertEq(address(account).balance, 0.9 ether);
    }

    /// Legitimate factory initCode still deploys the predicted sender and runs an ECDSA UserOp.
    function test_InitCodeDeploysFactoryAccount() public {
        bytes memory initData = abi.encode(ownerAddress);
        uint256 salt = 4242;
        address predicted = factory.getAddress(address(ecdsaValidator), initData, salt);

        bytes memory execCallData = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            address(target),
            0,
            abi.encodeWithSelector(MockTarget.increment.selector)
        );

        UserOperation memory userOp;
        userOp.sender = predicted;
        userOp.nonce = 0;
        userOp.initCode = abi.encodePacked(
            address(factory),
            abi.encodeCall(
                QuantumSafeAccountFactory.createAccount,
                (address(ecdsaValidator), initData, salt)
            )
        );
        userOp.callData = execCallData;
        userOp.callGasLimit = 100000;
        userOp.verificationGasLimit = 200000;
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
        assertEq(predicted.code.length > 0, true);
        assertTrue(factory.isAccount(predicted));
        assertEq(target.count(), 1);
    }

    function _merkleOtsRoots() internal view returns (bytes32[16] memory otsRoots) {
        for (uint256 k = 0; k < 16; k++) {
            bytes32[67] memory seeds;
            for (uint256 i = 0; i < 67; i++) {
                seeds[i] = _getTreeSeed(k, i);
            }
            otsRoots[k] = hashValidator.computePublicKeyRoot(seeds);
        }
    }

    function _deployMerkleAccount(uint256 salt) internal returns (QuantumSafeAccount account, bytes32[16] memory otsRoots) {
        otsRoots = _merkleOtsRoots();
        account = factory.createAccount(
            address(hashValidator),
            abi.encode(hashValidator.computeMerkleRoot(otsRoots)),
            salt
        );
    }

    function _pqUserOp(address account, bytes memory callData) internal view returns (UserOperation memory userOp) {
        userOp.sender = account;
        userOp.nonce = entryPoint.getNonce(account, 0);
        userOp.callData = callData;
        userOp.callGasLimit = 150000;
        userOp.verificationGasLimit = 450000;
        userOp.preVerificationGas = 50000;
        userOp.maxFeePerGas = 1 gwei;
        userOp.maxPriorityFeePerGas = 1 gwei;
        userOp.paymasterAndData = abi.encodePacked(address(paymaster));
    }

    function _incrementCallData() internal view returns (bytes memory) {
        return abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            address(target),
            0,
            abi.encodeWithSelector(MockTarget.increment.selector)
        );
    }

    function _signMerkleOp(
        UserOperation memory userOp,
        uint256 leafIndex,
        bytes32[16] memory otsRoots,
        bytes32 nextCommitment
    ) internal view {
        bytes32 opHash = entryPoint.getUserOpHash(userOp);
        bytes32 digest = nextCommitment == bytes32(0) ? opHash : keccak256(abi.encode(opHash, nextCommitment));
        bytes32[67] memory sigLeaves = _signOtsLeaf(leafIndex, digest);
        bytes32[4] memory proof = hashValidator.getMerkleProof(otsRoots, leafIndex);
        if (nextCommitment == bytes32(0)) {
            userOp.signature = abi.encodePacked(uint256(leafIndex), sigLeaves, proof);
        } else {
            userOp.signature = abi.encodePacked(uint256(leafIndex), sigLeaves, proof, nextCommitment);
        }
    }

    function _burnMerkleLeaves(address account, bytes32[16] memory otsRoots, uint256 n) internal {
        for (uint256 i = 0; i < n; i++) {
            bytes32 dummy = keccak256(abi.encodePacked("burn-leaf", i));
            bytes32[67] memory sigLeaves = _signOtsLeaf(i, dummy);
            bytes32[4] memory proof = hashValidator.getMerkleProof(otsRoots, i);
            bytes memory sig = abi.encodePacked(uint256(i), sigLeaves, proof);
            vm.prank(account);
            uint256 vd = hashValidator.validateSignature(account, dummy, sig);
            require(vd == 0, "leaf burn failed");
        }
    }

    /// Finding 5: a normal transfer still works while 2 or more leaves remain.
    function test_Finding5_TransferWithTwoLeavesLeft() public {
        (QuantumSafeAccount account, bytes32[16] memory otsRoots) = _deployMerkleAccount(5001);
        _burnMerkleLeaves(address(account), otsRoots, 14);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 2);

        UserOperation memory userOp = _pqUserOp(address(account), _incrementCallData());
        _signMerkleOp(userOp, 14, otsRoots, bytes32(0));
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;
        entryPoint.handleOps(ops, beneficiary);

        assertEq(target.count(), 1);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 1);
        assertEq(hashValidator.isLeafUsed(address(account), 14), true);
    }

    /// Finding 5: the last unused leaf cannot sign a normal transfer.
    function test_Finding5_LastLeafNormalTransferFails() public {
        (QuantumSafeAccount account, bytes32[16] memory otsRoots) = _deployMerkleAccount(5002);
        _burnMerkleLeaves(address(account), otsRoots, 15);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 1);

        UserOperation memory userOp = _pqUserOp(address(account), _incrementCallData());
        _signMerkleOp(userOp, 15, otsRoots, bytes32(0));
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;

        vm.expectRevert("EntryPoint: account validation failed");
        entryPoint.handleOps(ops, beneficiary);

        assertEq(target.count(), 0);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 1);
        assertEq(hashValidator.isLeafUsed(address(account), 15), false);
    }

    /// Finding 5: the last unused leaf can install the next batch via nextKeyCommitment.
    function test_Finding5_LastLeafRotationSucceeds() public {
        (QuantumSafeAccount account, bytes32[16] memory otsRoots) = _deployMerkleAccount(5003);
        _burnMerkleLeaves(address(account), otsRoots, 15);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 1);
        bytes32 oldRoot = hashValidator.pqPublicKeys(address(account));
        bytes32 nextRoot = keccak256("finding5_batch_2");

        UserOperation memory userOp = _pqUserOp(address(account), _incrementCallData());
        _signMerkleOp(userOp, 15, otsRoots, nextRoot);
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;
        entryPoint.handleOps(ops, beneficiary);

        assertEq(target.count(), 1);
        assertEq(hashValidator.pqPublicKeys(address(account)), nextRoot);
        assertEq(hashValidator.currentEpoch(address(account)), 2);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 16);
        assertEq(hashValidator.isLeafUsed(address(account), 15), false, "leaf 15 of epoch 1; epoch 2 is fresh");
        assertTrue(oldRoot != nextRoot);
    }

    /// Finding 5: with 2 leaves left, proposing and executing switch to ECDSA completes via nextCommitment on last leaf.
    function test_Finding5_SwitchToEcdsaWithTwoLeavesLeft() public {
        (QuantumSafeAccount account, bytes32[16] memory otsRoots) = _deployMerkleAccount(5004);
        _burnMerkleLeaves(address(account), otsRoots, 14);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 2);

        bytes memory ecdsaInit = abi.encode(ownerAddress);
        bytes memory proposeCall = abi.encodeWithSelector(
            QuantumSafeAccount.proposeValidatorSwitch.selector,
            address(ecdsaValidator),
            ecdsaInit
        );
        UserOperation memory userOp = _pqUserOp(address(account), proposeCall);
        userOp.callGasLimit = 200000;
        _signMerkleOp(userOp, 14, otsRoots, bytes32(0));
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 1);

        vm.warp(block.timestamp + 24 hours);

        bytes32 freshRoot = keccak256("finding5_switch_next_batch");
        bytes memory execCall = abi.encodeWithSelector(
            QuantumSafeAccount.executeValidatorSwitch.selector,
            address(ecdsaValidator),
            ecdsaInit
        );
        UserOperation memory execOp = _pqUserOp(address(account), execCall);
        execOp.callGasLimit = 200000;
        _signMerkleOp(execOp, 15, otsRoots, freshRoot);
        ops[0] = execOp;
        entryPoint.handleOps(ops, beneficiary);

        assertEq(account.activeValidator(), address(ecdsaValidator));
        assertEq(ecdsaValidator.owners(address(account)), ownerAddress);
    }

    function _merkleOtsRootsTagged(bytes32 tag) internal view returns (bytes32[16] memory otsRoots) {
        for (uint256 k = 0; k < 16; k++) {
            bytes32[67] memory seeds;
            for (uint256 i = 0; i < 67; i++) {
                seeds[i] = keccak256(abi.encodePacked("tree_seed", tag, k, i));
            }
            otsRoots[k] = hashValidator.computePublicKeyRoot(seeds);
        }
    }

    function _signOtsLeafTagged(bytes32 tag, uint256 leafIndex, bytes32 opHash) internal view returns (bytes32[67] memory sigLeaves) {
        uint8[67] memory digits = hashValidator.computeDigits(opHash);
        for (uint256 i = 0; i < 67; i++) {
            bytes32 cur = keccak256(abi.encodePacked("tree_seed", tag, leafIndex, i));
            for (uint8 s = 0; s < digits[i]; s++) {
                cur = keccak256(abi.encodePacked(cur, uint8(i)));
            }
            sigLeaves[i] = cur;
        }
    }

    function _signMerkleOpTagged(
        UserOperation memory userOp,
        uint256 leafIndex,
        bytes32[16] memory otsRoots,
        bytes32 nextCommitment,
        bytes32 tag
    ) internal view {
        bytes32 opHash = entryPoint.getUserOpHash(userOp);
        bytes32 digest = nextCommitment == bytes32(0) ? opHash : keccak256(abi.encode(opHash, nextCommitment));
        bytes32[67] memory sigLeaves = _signOtsLeafTagged(tag, leafIndex, digest);
        bytes32[4] memory proof = hashValidator.getMerkleProof(otsRoots, leafIndex);
        if (nextCommitment == bytes32(0)) {
            userOp.signature = abi.encodePacked(uint256(leafIndex), sigLeaves, proof);
        } else {
            userOp.signature = abi.encodePacked(uint256(leafIndex), sigLeaves, proof, nextCommitment);
        }
    }

    function _burnAllExcept(address account, bytes32[16] memory otsRoots, uint256 keep) internal {
        for (uint256 i = 0; i < 16; i++) {
            if (i == keep) continue;
            bytes32 dummy = keccak256(abi.encodePacked("burn-except", i, keep));
            bytes32[67] memory sigLeaves = _signOtsLeaf(i, dummy);
            bytes32[4] memory proof = hashValidator.getMerkleProof(otsRoots, i);
            bytes memory sig = abi.encodePacked(uint256(i), sigLeaves, proof);
            vm.prank(account);
            uint256 vd = hashValidator.validateSignature(account, dummy, sig);
            require(vd == 0, "leaf burn failed");
        }
    }

    function _signEcdsaOp(UserOperation memory userOp) internal view {
        bytes32 opHash = entryPoint.getUserOpHash(userOp);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerPrivateKey, opHash);
        userOp.signature = abi.encodePacked(r, s, v);
    }

    /// Finding 5: last unused key need not be index 15.
    function test_Finding5_LastUnusedKeyNeedNotBeIndex15() public {
        (QuantumSafeAccount account, bytes32[16] memory otsRoots) = _deployMerkleAccount(5005);
        _burnAllExcept(address(account), otsRoots, 3);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 1);
        assertEq(hashValidator.isLeafUsed(address(account), 3), false);

        UserOperation memory failOp = _pqUserOp(address(account), _incrementCallData());
        _signMerkleOp(failOp, 3, otsRoots, bytes32(0));
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = failOp;
        vm.expectRevert("EntryPoint: account validation failed");
        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 0);

        bytes32 nextRoot = keccak256("finding5_not_index_15");
        UserOperation memory rotOp = _pqUserOp(address(account), _incrementCallData());
        _signMerkleOp(rotOp, 3, otsRoots, nextRoot);
        ops[0] = rotOp;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 1);
        assertEq(hashValidator.pqPublicKeys(address(account)), nextRoot);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 16);
    }

    /// Finding 5: rotating onto the current root is rejected so old keys stay spent.
    function test_Finding5_SameRootNextCommitmentRejected() public {
        (QuantumSafeAccount account, bytes32[16] memory otsRoots) = _deployMerkleAccount(5006);
        bytes32 currentRoot = hashValidator.pqPublicKeys(address(account));

        UserOperation memory userOp = _pqUserOp(address(account), _incrementCallData());
        _signMerkleOp(userOp, 0, otsRoots, currentRoot);
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;
        vm.expectRevert("EntryPoint: account validation failed");
        entryPoint.handleOps(ops, beneficiary);

        assertEq(hashValidator.pqPublicKeys(address(account)), currentRoot);
        assertEq(hashValidator.currentEpoch(address(account)), 1);
        assertEq(hashValidator.isLeafUsed(address(account), 0), false);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 16);
    }

    /// Finding 5: last-key reseed, switch to ECDSA, switch back to a new Winternitz OTS batch.
    function test_Finding5_ReseedThenEcdsaThenWotsGivesFreshKeys() public {
        (QuantumSafeAccount account, bytes32[16] memory otsRoots1) = _deployMerkleAccount(5007);
        _burnMerkleLeaves(address(account), otsRoots1, 15);

        bytes32 tag2 = keccak256("finding5_tree2");
        bytes32[16] memory otsRoots2 = _merkleOtsRootsTagged(tag2);
        bytes32 merkle2 = hashValidator.computeMerkleRoot(otsRoots2);

        UserOperation memory reseedOp = _pqUserOp(address(account), _incrementCallData());
        _signMerkleOp(reseedOp, 15, otsRoots1, merkle2);
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = reseedOp;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(hashValidator.currentEpoch(address(account)), 2);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 16);

        bytes memory ecdsaInit = abi.encode(ownerAddress);
        bytes memory proposeEcdsa = abi.encodeWithSelector(
            QuantumSafeAccount.proposeValidatorSwitch.selector,
            address(ecdsaValidator),
            ecdsaInit
        );
        UserOperation memory ecdsaOp = _pqUserOp(address(account), proposeEcdsa);
        ecdsaOp.callGasLimit = 200000;
        _signMerkleOpTagged(ecdsaOp, 0, otsRoots2, bytes32(0), tag2);
        ops[0] = ecdsaOp;
        entryPoint.handleOps(ops, beneficiary);

        vm.warp(block.timestamp + 24 hours);

        bytes memory execEcdsa = abi.encodeWithSelector(
            QuantumSafeAccount.executeValidatorSwitch.selector,
            address(ecdsaValidator),
            ecdsaInit
        );
        UserOperation memory execEcdsaOp = _pqUserOp(address(account), execEcdsa);
        execEcdsaOp.callGasLimit = 200000;
        _signMerkleOpTagged(execEcdsaOp, 1, otsRoots2, bytes32(0), tag2);
        ops[0] = execEcdsaOp;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(account.activeValidator(), address(ecdsaValidator));

        bytes32 tag3 = keccak256("finding5_tree3");
        bytes32[16] memory otsRoots3 = _merkleOtsRootsTagged(tag3);
        bytes32 merkle3 = hashValidator.computeMerkleRoot(otsRoots3);
        bytes memory wotsInit = abi.encode(merkle3);
        bytes memory proposeWots = abi.encodeWithSelector(
            QuantumSafeAccount.proposeValidatorSwitch.selector,
            address(hashValidator),
            wotsInit
        );
        UserOperation memory wotsOp = _pqUserOp(address(account), proposeWots);
        wotsOp.callGasLimit = 200000;
        wotsOp.verificationGasLimit = 200000;
        _signEcdsaOp(wotsOp);
        ops[0] = wotsOp;
        entryPoint.handleOps(ops, beneficiary);

        vm.warp(block.timestamp + 24 hours);

        bytes memory execWots = abi.encodeWithSelector(
            QuantumSafeAccount.executeValidatorSwitch.selector,
            address(hashValidator),
            wotsInit
        );
        UserOperation memory execWotsOp = _pqUserOp(address(account), execWots);
        execWotsOp.callGasLimit = 200000;
        execWotsOp.verificationGasLimit = 200000;
        _signEcdsaOp(execWotsOp);
        ops[0] = execWotsOp;
        entryPoint.handleOps(ops, beneficiary);

        assertEq(account.activeValidator(), address(hashValidator));
        assertEq(hashValidator.pqPublicKeys(address(account)), merkle3);
        assertEq(hashValidator.currentEpoch(address(account)), 3);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 16);

        UserOperation memory xfer = _pqUserOp(address(account), _incrementCallData());
        _signMerkleOpTagged(xfer, 0, otsRoots3, bytes32(0), tag3);
        ops[0] = xfer;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 2);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 15);
    }

    /// Finding 6: EIP-1271 must return the magic value for a valid Winternitz signature
    /// without marking the leaf used (staticcall / checkSignature).
    function test_IsValidSignatureReturnsErc1271MagicForWinternitz() public {
        (QuantumSafeAccount account, bytes32[16] memory otsRoots) = _deployMerkleAccount(1271);
        bytes32 hash = keccak256("eip1271-winternitz");
        bytes32[67] memory sigLeaves = _signOtsLeaf(0, hash);
        bytes32[4] memory proof = hashValidator.getMerkleProof(otsRoots, 0);
        bytes memory signature = abi.encodePacked(uint256(0), sigLeaves, proof);

        bytes4 magic = account.isValidSignature(hash, signature);
        assertEq(magic, bytes4(0x1626ba7e), "ERC-1271 magic for a valid Winternitz signature");
        assertEq(hashValidator.isLeafUsed(address(account), 0), false, "view check must not consume the leaf");
        assertEq(hashValidator.getRemainingSignatures(address(account)), 16);

        bytes memory bad = abi.encodePacked(uint256(1), sigLeaves, proof);
        assertEq(account.isValidSignature(hash, bad), bytes4(0xffffffff), "invalid signature is not magic");
    }

    function _ecdsaSponsoredOp(address account, bytes memory callData) internal view returns (UserOperation memory userOp) {
        userOp.sender = account;
        userOp.nonce = entryPoint.getNonce(account, 0);
        userOp.callData = callData;
        userOp.callGasLimit = 100000;
        userOp.verificationGasLimit = 150000;
        userOp.preVerificationGas = 50000;
        userOp.maxFeePerGas = 1 gwei;
        userOp.maxPriorityFeePerGas = 1 gwei;
        userOp.paymasterAndData = abi.encodePacked(address(paymaster));
        bytes32 userOpHash = entryPoint.getUserOpHash(userOp);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerPrivateKey, userOpHash);
        userOp.signature = abi.encodePacked(r, s, v);
    }

    function test_PaymasterRejectsUnlistedFactoryAccountByDefault() public {
        paymaster.setSponsorFactoryAccounts(false);
        QuantumSafeAccount account = factory.createAccount(
            address(ecdsaValidator),
            abi.encode(ownerAddress),
            8001
        );
        UserOperation memory userOp = _ecdsaSponsoredOp(address(account), _incrementCallData());
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = userOp;
        vm.expectRevert("EntryPoint: paymaster validation failed");
        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 0);

        address[] memory listed = new address[](1);
        listed[0] = address(account);
        paymaster.setSponsoredAccounts(listed, true);
        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 1);
    }

    function test_PaymasterPerAccountCapsBlockDrainWhenFactorySponsored() public {
        paymaster.setSponsorFactoryAccounts(true);
        paymaster.setAccountLimits(1 ether, 1);
        QuantumSafeAccount account = factory.createAccount(
            address(ecdsaValidator),
            abi.encode(ownerAddress),
            8002
        );
        UserOperation memory first = _ecdsaSponsoredOp(address(account), _incrementCallData());
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = first;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 1);
        assertEq(paymaster.accountOps(address(account)), 1);

        UserOperation memory second = _ecdsaSponsoredOp(address(account), _incrementCallData());
        ops[0] = second;
        vm.expectRevert("EntryPoint: paymaster validation failed");
        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 1);

        QuantumSafeAccount costly = factory.createAccount(
            address(ecdsaValidator),
            abi.encode(ownerAddress),
            8003
        );
        paymaster.setAccountLimits(1, 100);
        UserOperation memory tooCostly = _ecdsaSponsoredOp(address(costly), _incrementCallData());
        ops[0] = tooCostly;
        vm.expectRevert("EntryPoint: paymaster validation failed");
        entryPoint.handleOps(ops, beneficiary);
        assertEq(paymaster.accountOps(address(costly)), 0);
    }

    function test_SenderCreatorOnlyEntryPointCanCreateSender() public {
        SenderCreator sc = entryPoint.senderCreator();
        assertEq(sc.entryPoint(), address(entryPoint));
        bytes memory initData = abi.encode(ownerAddress);
        uint256 salt = 8004;
        bytes memory initCode = abi.encodePacked(
            address(factory),
            abi.encodeCall(
                QuantumSafeAccountFactory.createAccount,
                (address(ecdsaValidator), initData, salt)
            )
        );
        vm.expectRevert("SenderCreator: only EntryPoint");
        sc.createSender(initCode);
        assertEq(factory.getAddress(address(ecdsaValidator), initData, salt).code.length, 0);
    }

    function test_HashBasedValidatorRejectsReusedOlderRoot() public {
        bytes32 rootA = keccak256("root-history-A");
        bytes32 rootB = keccak256("root-history-B");
        QuantumSafeAccount account = factory.createAccount(
            address(hashValidator),
            abi.encode(rootA),
            8005
        );
        assertTrue(hashValidator.usedRoots(address(account), rootA));

        vm.prank(address(account));
        hashValidator.rotateKey(rootB);
        assertEq(hashValidator.pqPublicKeys(address(account)), rootB);
        assertEq(hashValidator.currentEpoch(address(account)), 2);
        assertTrue(hashValidator.usedRoots(address(account), rootB));

        vm.prank(address(account));
        vm.expectRevert("HashBasedValidator: root already used");
        hashValidator.rotateKey(rootA);

        vm.prank(address(account));
        vm.expectRevert("HashBasedValidator: root already used");
        hashValidator.initAccount(address(account), abi.encode(rootA));

        vm.prank(address(account));
        hashValidator.rotateKey(rootB);
        assertEq(hashValidator.currentEpoch(address(account)), 2, "no-op rotateKey must not bump epoch");

        (QuantumSafeAccount merkleAcct, bytes32[16] memory otsRoots1) = _deployMerkleAccount(8006);
        bytes32 merkle1 = hashValidator.pqPublicKeys(address(merkleAcct));
        bytes32 tag2 = keccak256("root-history-tree2");
        bytes32[16] memory otsRoots2 = _merkleOtsRootsTagged(tag2);
        bytes32 merkle2 = hashValidator.computeMerkleRoot(otsRoots2);

        UserOperation memory rotOp = _pqUserOp(
            address(merkleAcct),
            abi.encodeWithSelector(
                QuantumSafeAccount.execute.selector,
                address(hashValidator),
                0,
                abi.encodeWithSelector(HashBasedValidator.rotateKey.selector, merkle2)
            )
        );
        rotOp.callGasLimit = 200000;
        _signMerkleOp(rotOp, 0, otsRoots1, merkle2);
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = rotOp;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(hashValidator.pqPublicKeys(address(merkleAcct)), merkle2);
        assertEq(hashValidator.currentEpoch(address(merkleAcct)), 2, "atomic rotateKey no-op does not double epoch");
        assertTrue(hashValidator.usedRoots(address(merkleAcct), merkle2));

        UserOperation memory backToOld = _pqUserOp(address(merkleAcct), _incrementCallData());
        _signMerkleOpTagged(backToOld, 0, otsRoots2, merkle1, tag2);
        ops[0] = backToOld;
        vm.expectRevert("EntryPoint: account validation failed");
        entryPoint.handleOps(ops, beneficiary);
        assertEq(hashValidator.pqPublicKeys(address(merkleAcct)), merkle2);
    }

    function test_EntryPointWithdrawToAndHandleOpsRejectReentrancy() public {
        ReenterWithdraw attacker = new ReenterWithdraw(entryPoint);
        vm.deal(address(this), 10 ether);
        entryPoint.depositTo{value: 2 ether}(address(attacker));
        vm.prank(address(attacker));
        vm.expectRevert("EntryPoint: withdrawal failed");
        attacker.attack();
        assertEq(entryPoint.balanceOf(address(attacker)), 2 ether);

        ReenterHandleOps reenter = new ReenterHandleOps(entryPoint);
        entryPoint.depositTo{value: 1 ether}(address(reenter));
        UserOperation memory op;
        op.sender = address(reenter);
        op.nonce = 0;
        op.callGasLimit = 100000;
        op.verificationGasLimit = 150000;
        op.preVerificationGas = 21000;
        op.maxFeePerGas = 1 gwei;
        op.maxPriorityFeePerGas = 1 gwei;
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;
        vm.expectRevert("EntryPoint: reentrant");
        entryPoint.handleOps(ops, beneficiary);
    }

    function _recoveryDigest(
        address account,
        uint256 recoveryEpoch,
        uint256 curEpoch,
        bytes32 newMerkleRoot
    ) internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                "QUANTUMSAFE_RECOVERY_V2",
                block.chainid,
                address(hashValidator),
                account,
                recoveryEpoch,
                curEpoch,
                newMerkleRoot
            )
        );
    }

    function _signRecoveryLeaf(
        bytes32 tag,
        bytes32[16] memory recOtsRoots,
        uint256 leafIndex,
        bytes32 digest
    ) internal view returns (bytes memory) {
        bytes32[67] memory sigLeaves = _signOtsLeafTagged(tag, leafIndex, digest);
        bytes32[4] memory proof = hashValidator.getMerkleProof(recOtsRoots, leafIndex);
        return abi.encodePacked(uint256(leafIndex), sigLeaves, proof);
    }

    function test_V2_VersionAndLegacySetValidatorReverts() public {
        QuantumSafeAccount account = factory.createAccount(
            address(ecdsaValidator),
            abi.encode(ownerAddress),
            20001
        );
        assertEq(account.VERSION(), "2.0.0-quantum-safe");
        assertEq(account.VALIDATOR_SWITCH_DELAY(), 24 hours);

        vm.prank(address(entryPoint));
        vm.expectRevert("QuantumSafeAccount: use 24h timelocked proposeValidatorSwitch and executeValidatorSwitch");
        account.setValidator(address(hashValidator), abi.encode(keccak256("unused")));
    }

    function test_V2_TimelockedValidatorSwitch_FullFlowAndGuards() public {
        QuantumSafeAccount account = factory.createAccount(
            address(ecdsaValidator),
            abi.encode(ownerAddress),
            20002
        );
        bytes32 newRoot = keccak256("v2_timelock_pq_root");
        bytes memory pqInit = abi.encode(newRoot);

        // Propose switch
        UserOperation memory proposeOp = _ecdsaSponsoredOp(
            address(account),
            abi.encodeWithSelector(
                QuantumSafeAccount.proposeValidatorSwitch.selector,
                address(hashValidator),
                pqInit
            )
        );
        proposeOp.callGasLimit = 200000;
        _signEcdsaOp(proposeOp);
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = proposeOp;
        entryPoint.handleOps(ops, beneficiary);

        (address pendingVal, bytes32 pendingHash, uint64 executeAfter) = account.pendingValidatorSwitch();
        assertEq(pendingVal, address(hashValidator));
        assertEq(pendingHash, keccak256(pqInit));
        assertEq(executeAfter, uint64(block.timestamp + 24 hours));

        // Execute immediately reverts
        vm.prank(address(entryPoint));
        vm.expectRevert("QuantumSafeAccount: validator switch timelocked");
        account.executeValidatorSwitch(address(hashValidator), pqInit);

        // Execute 1 second before delay expires reverts
        vm.warp(executeAfter - 1);
        vm.prank(address(entryPoint));
        vm.expectRevert("QuantumSafeAccount: validator switch timelocked");
        account.executeValidatorSwitch(address(hashValidator), pqInit);

        // Warp to exact ready time
        vm.warp(executeAfter);

        // Wrong _initData reverts
        vm.prank(address(entryPoint));
        vm.expectRevert("QuantumSafeAccount: initData mismatch");
        account.executeValidatorSwitch(address(hashValidator), abi.encode(keccak256("wrong_root")));

        // Wrong _newValidator reverts
        vm.prank(address(entryPoint));
        vm.expectRevert("QuantumSafeAccount: validator mismatch");
        account.executeValidatorSwitch(makeAddr("otherValidator"), pqInit);

        // Matching args succeed
        UserOperation memory execOp = _ecdsaSponsoredOp(
            address(account),
            abi.encodeWithSelector(
                QuantumSafeAccount.executeValidatorSwitch.selector,
                address(hashValidator),
                pqInit
            )
        );
        execOp.callGasLimit = 200000;
        _signEcdsaOp(execOp);
        ops[0] = execOp;
        entryPoint.handleOps(ops, beneficiary);

        assertEq(account.activeValidator(), address(hashValidator));
        assertEq(hashValidator.pqPublicKeys(address(account)), newRoot);
        (address clearedVal, , ) = account.pendingValidatorSwitch();
        assertEq(clearedVal, address(0));

        // Re-executing reverts because pending switch was cleared
        vm.prank(address(entryPoint));
        vm.expectRevert("QuantumSafeAccount: no pending validator switch");
        account.executeValidatorSwitch(address(hashValidator), pqInit);
    }

    function test_V2_CancelValidatorSwitch() public {
        QuantumSafeAccount account = factory.createAccount(
            address(ecdsaValidator),
            abi.encode(ownerAddress),
            20003
        );
        bytes memory pqInit = abi.encode(keccak256("v2_cancel_root"));

        UserOperation memory proposeOp = _ecdsaSponsoredOp(
            address(account),
            abi.encodeWithSelector(
                QuantumSafeAccount.proposeValidatorSwitch.selector,
                address(hashValidator),
                pqInit
            )
        );
        proposeOp.callGasLimit = 200000;
        _signEcdsaOp(proposeOp);
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = proposeOp;
        entryPoint.handleOps(ops, beneficiary);

        (address pendingVal, , uint64 executeAfter) = account.pendingValidatorSwitch();
        assertEq(pendingVal, address(hashValidator));

        UserOperation memory cancelOp = _ecdsaSponsoredOp(
            address(account),
            abi.encodeWithSelector(QuantumSafeAccount.cancelValidatorSwitch.selector)
        );
        cancelOp.callGasLimit = 150000;
        _signEcdsaOp(cancelOp);
        ops[0] = cancelOp;
        entryPoint.handleOps(ops, beneficiary);

        (address afterCancelVal, bytes32 afterCancelHash, uint64 afterCancelTime) = account.pendingValidatorSwitch();
        assertEq(afterCancelVal, address(0));
        assertEq(afterCancelHash, bytes32(0));
        assertEq(afterCancelTime, 0);

        // Executing after 24h must revert
        vm.warp(executeAfter);
        vm.prank(address(entryPoint));
        vm.expectRevert("QuantumSafeAccount: no pending validator switch");
        account.executeValidatorSwitch(address(hashValidator), pqInit);

        // Canceling again must revert
        vm.prank(address(entryPoint));
        vm.expectRevert("QuantumSafeAccount: no pending validator switch");
        account.cancelValidatorSwitch();
    }

    function test_V2_ValidatorSwitch_UnauthorizedCallersRevert() public {
        QuantumSafeAccount account = factory.createAccount(
            address(ecdsaValidator),
            abi.encode(ownerAddress),
            20004
        );
        address attacker = makeAddr("attackerV2");
        bytes memory data = abi.encode(keccak256("evil"));

        vm.startPrank(attacker);
        vm.expectRevert("QuantumSafeAccount: unauthorized execution");
        account.proposeValidatorSwitch(address(hashValidator), data);

        vm.expectRevert("QuantumSafeAccount: unauthorized execution");
        account.executeValidatorSwitch(address(hashValidator), data);

        vm.expectRevert("QuantumSafeAccount: unauthorized execution");
        account.cancelValidatorSwitch();

        vm.expectRevert("QuantumSafeAccount: unauthorized execution");
        account.setValidator(address(hashValidator), data);
        vm.stopPrank();
    }

    function test_V2_RecoveryLeaves_SetAndRecoverMerkleRoot() public {
        (QuantumSafeAccount account, bytes32[16] memory otsRoots1) = _deployMerkleAccount(20005);

        bytes32 recTag = keccak256("v2_recovery_tree_1");
        bytes32[16] memory recOtsRoots = _merkleOtsRootsTagged(recTag);
        bytes32 recRoot = hashValidator.computeMerkleRoot(recOtsRoots);

        // Account sets its offline recovery root via execute()
        bytes memory setRecCall = abi.encodeWithSelector(
            QuantumSafeAccount.execute.selector,
            address(hashValidator),
            0,
            abi.encodeWithSelector(HashBasedValidator.setRecoveryRoot.selector, recRoot)
        );
        UserOperation memory setRecOp = _pqUserOp(address(account), setRecCall);
        setRecOp.callGasLimit = 200000;
        _signMerkleOp(setRecOp, 0, otsRoots1, bytes32(0));
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = setRecOp;
        entryPoint.handleOps(ops, beneficiary);

        (bytes32 storedRoot, uint256 storedEpoch, uint256 usedCount) = hashValidator.getRecoveryState(address(account));
        assertEq(storedRoot, recRoot);
        assertEq(storedEpoch, 1);
        assertEq(usedCount, 0);

        // Build fresh daily PQ batch #2
        bytes32 tag2 = keccak256("v2_daily_tree_2");
        bytes32[16] memory otsRoots2 = _merkleOtsRootsTagged(tag2);
        bytes32 merkle2 = hashValidator.computeMerkleRoot(otsRoots2);

        bytes32 digest = _recoveryDigest(address(account), 1, 1, merkle2);
        bytes memory recSig = _signRecoveryLeaf(recTag, recOtsRoots, 0, digest);

        // Anyone (e.g., an unprivileged relayer) can submit a valid recovery signature
        address relayer = makeAddr("recoveryRelayer");
        vm.prank(relayer);
        hashValidator.recoverMerkleRoot(address(account), merkle2, recSig);

        assertEq(hashValidator.pqPublicKeys(address(account)), merkle2);
        assertEq(hashValidator.currentEpoch(address(account)), 2);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 16);
        assertTrue(hashValidator.usedRoots(address(account), merkle2));

        (storedRoot, storedEpoch, usedCount) = hashValidator.getRecoveryState(address(account));
        assertEq(storedRoot, recRoot);
        assertEq(storedEpoch, 1);
        assertEq(usedCount, 1);
        assertTrue(hashValidator.usedRecoveryLeaves(address(account), 1, 0));

        // Sign and execute a normal UserOp with the newly recovered daily batch #2
        UserOperation memory xfer = _pqUserOp(address(account), _incrementCallData());
        _signMerkleOpTagged(xfer, 0, otsRoots2, bytes32(0), tag2);
        ops[0] = xfer;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 1);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 15);
    }

    function test_V2_RecoveryLeaves_ReplayReuseAndInvalidSigRevert() public {
        (QuantumSafeAccount account, ) = _deployMerkleAccount(20006);
        bytes32 merkle1 = hashValidator.pqPublicKeys(address(account));

        bytes32 recTag = keccak256("v2_recovery_tree_guards");
        bytes32[16] memory recOtsRoots = _merkleOtsRootsTagged(recTag);
        bytes32 recRoot = hashValidator.computeMerkleRoot(recOtsRoots);

        vm.prank(address(account));
        hashValidator.setRecoveryRoot(recRoot);

        bytes32 merkle2 = keccak256("v2_fresh_daily_2");
        bytes32 digest1 = _recoveryDigest(address(account), 1, 1, merkle2);
        bytes memory recSig0 = _signRecoveryLeaf(recTag, recOtsRoots, 0, digest1);
        hashValidator.recoverMerkleRoot(address(account), merkle2, recSig0);
        assertEq(hashValidator.currentEpoch(address(account)), 2);

        // Replaying recovery leaf 0 reverts
        bytes32 merkle3 = keccak256("v2_fresh_daily_3");
        bytes32 digestReplay = _recoveryDigest(address(account), 1, 2, merkle3);
        bytes memory replaySig = _signRecoveryLeaf(recTag, recOtsRoots, 0, digestReplay);
        vm.expectRevert("HashBasedValidator: recovery leaf already used");
        hashValidator.recoverMerkleRoot(address(account), merkle3, replaySig);

        // Reusing old daily root (merkle1) with unused leaf 1 reverts
        bytes32 digestReuse = _recoveryDigest(address(account), 1, 2, merkle1);
        bytes memory reuseSig = _signRecoveryLeaf(recTag, recOtsRoots, 1, digestReuse);
        vm.expectRevert("HashBasedValidator: root already used");
        hashValidator.recoverMerkleRoot(address(account), merkle1, reuseSig);

        // Invalid signature length reverts
        vm.expectRevert("HashBasedValidator: invalid recovery signature length");
        hashValidator.recoverMerkleRoot(address(account), merkle3, hex"1234");

        // Invalid signature (wrong digest) reverts
        bytes32 wrongDigest = keccak256("wrong_recovery_digest");
        bytes memory badSig = _signRecoveryLeaf(recTag, recOtsRoots, 1, wrongDigest);
        vm.expectRevert("HashBasedValidator: invalid recovery signature");
        hashValidator.recoverMerkleRoot(address(account), merkle3, badSig);

        // Valid unused leaf 1 with fresh root succeeds
        bytes32 digest2 = _recoveryDigest(address(account), 1, 2, merkle3);
        bytes memory validSig1 = _signRecoveryLeaf(recTag, recOtsRoots, 1, digest2);
        hashValidator.recoverMerkleRoot(address(account), merkle3, validSig1);
        assertEq(hashValidator.pqPublicKeys(address(account)), merkle3);
        assertEq(hashValidator.currentEpoch(address(account)), 3);
        (, , uint256 usedCount) = hashValidator.getRecoveryState(address(account));
        assertEq(usedCount, 2);
    }

    function test_V2_RecoveryLeaves_UnauthorizedSetRecoveryRootCannotOverwrite() public {
        (QuantumSafeAccount account, ) = _deployMerkleAccount(20007);
        bytes32 activeRoot = hashValidator.pqPublicKeys(address(account));
        bytes32 recRootA = keccak256("account_recovery_root_A");
        bytes32 evilRoot = keccak256("attacker_recovery_root");

        // Zero root and active root are rejected
        vm.prank(address(account));
        vm.expectRevert("HashBasedValidator: invalid recovery root");
        hashValidator.setRecoveryRoot(bytes32(0));

        vm.prank(address(account));
        vm.expectRevert("HashBasedValidator: recovery root matches active root");
        hashValidator.setRecoveryRoot(activeRoot);

        vm.prank(address(account));
        hashValidator.setRecoveryRoot(recRootA);

        // Attacker calling setRecoveryRoot only affects attacker's own slot
        address attacker = makeAddr("recoveryAttacker");
        vm.prank(attacker);
        hashValidator.setRecoveryRoot(evilRoot);

        assertEq(hashValidator.recoveryRoots(address(account)), recRootA);
        assertEq(hashValidator.recoveryEpochs(address(account)), 1);
        assertEq(hashValidator.recoveryRoots(attacker), evilRoot);
        assertEq(hashValidator.recoveryEpochs(attacker), 1);
    }

    function _hybridFixture() internal returns (HybridValidator hybrid, QuantumSafeAccount account, bytes32[16] memory roots) {
        hybrid = new HybridValidator();
        roots = _merkleOtsRoots();
        account = factory.createAccount(address(hybrid), abi.encode(ownerAddress, hashValidator.computeMerkleRoot(roots)), 30001);
    }

    function _hybridSig(bytes32 hash, bytes32[16] memory roots, uint256 index, uint256 key, bytes32 nextRoot)
        internal view returns (bytes memory)
    {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, hash);
        bytes32 digest = nextRoot == bytes32(0) ? hash : keccak256(abi.encode(hash, nextRoot));
        bytes32[67] memory ots = _signOtsLeaf(index, digest);
        bytes32[4] memory proof = hashValidator.getMerkleProof(roots, index);
        if (nextRoot != bytes32(0)) return abi.encodePacked(r, s, v, index, ots, proof, nextRoot);
        return abi.encodePacked(r, s, v, index, ots, proof);
    }

    function test_Hybrid_ValidBurnsExactlyOneAndRejectsReplay() public {
        (HybridValidator hybrid, QuantumSafeAccount account, bytes32[16] memory roots) = _hybridFixture();
        bytes32 hash = keccak256("hybrid-valid");
        bytes memory sig = _hybridSig(hash, roots, 7, ownerPrivateKey, bytes32(0));
        assertEq(account.isValidSignature(hash, sig), bytes4(0x1626ba7e));
        assertEq(hybrid.getRemainingSignatures(address(account)), 16, "view must not burn");
        vm.prank(address(account));
        assertEq(hybrid.validateSignature(address(account), hash, sig), 0);
        assertEq(hybrid.totalConsumed(address(account)), 1);
        assertEq(hybrid.getRemainingSignatures(address(account)), 15);
        assertTrue(hybrid.isLeafUsed(address(account), 7));
        vm.prank(address(account));
        assertEq(hybrid.validateSignature(address(account), hash, sig), 1);
        assertEq(account.isValidSignature(hash, sig), bytes4(0xffffffff));
    }

    function test_Hybrid_InvalidEcdsaNeverBurnsValidWots() public {
        (HybridValidator hybrid, QuantumSafeAccount account, bytes32[16] memory roots) = _hybridFixture();
        bytes32 hash = keccak256("hybrid-invalid-owner");
        bytes memory bad = _hybridSig(hash, roots, 0, 0xb0b, bytes32(0));
        vm.prank(address(account));
        assertEq(hybrid.validateSignature(address(account), hash, bad), 1);
        assertFalse(hybrid.isLeafUsed(address(account), 0));
        assertEq(hybrid.totalConsumed(address(account)), 0);
        bytes memory good = _hybridSig(hash, roots, 0, ownerPrivateKey, bytes32(0));
        vm.prank(address(account));
        assertEq(hybrid.validateSignature(address(account), hash, good), 0);
    }

    function test_Hybrid_ValidEcdsaInvalidWotsDoesNotBurn() public {
        (HybridValidator hybrid, QuantumSafeAccount account, bytes32[16] memory roots) = _hybridFixture();
        bytes32 hash = keccak256("hybrid-invalid-wots");
        bytes memory sig = _hybridSig(hash, roots, 0, ownerPrivateKey, bytes32(0));
        sig[100] = bytes1(uint8(sig[100]) ^ 1);
        vm.prank(address(account));
        assertEq(hybrid.validateSignature(address(account), hash, sig), 1);
        assertEq(hybrid.totalConsumed(address(account)), 0);
    }

    function test_Hybrid_MalformedPayloadsAndBounds() public {
        (HybridValidator hybrid, QuantumSafeAccount account, bytes32[16] memory roots) = _hybridFixture();
        bytes32 hash = keccak256("hybrid-bounds");
        uint256[10] memory lengths = [uint256(0), 64, 65, 2209, 2368, 2370, 2400, 2402, 2433, 3000];
        for (uint256 j; j < lengths.length; ++j) {
            bytes memory malformed = new bytes(lengths[j]);
            vm.prank(address(account));
            assertEq(hybrid.validateSignature(address(account), hash, malformed), 1);
            assertEq(hybrid.checkSignature(address(account), hash, malformed), 1);
        }
        bytes memory outOfBounds = _hybridSig(hash, roots, 0, ownerPrivateKey, bytes32(0));
        // Leaf index begins immediately after the 65-byte ECDSA prefix.
        outOfBounds[96] = bytes1(uint8(16));
        vm.prank(address(account));
        assertEq(hybrid.validateSignature(address(account), hash, outOfBounds), 1);
        assertEq(hybrid.totalConsumed(address(account)), 0);
    }

    function test_Hybrid_UnauthorizedCallerCannotBurnOrInitialize() public {
        (HybridValidator hybrid, QuantumSafeAccount account, bytes32[16] memory roots) = _hybridFixture();
        bytes32 hash = keccak256("hybrid-caller");
        bytes memory sig = _hybridSig(hash, roots, 0, ownerPrivateKey, bytes32(0));
        vm.expectRevert("HybridValidator: caller must be account");
        hybrid.validateSignature(address(account), hash, sig);
        vm.expectRevert("ECDSAValidator: caller must be account");
        hybrid.initAccount(address(account), abi.encode(ownerAddress, bytes32(uint256(1))));
        assertEq(hybrid.totalConsumed(address(account)), 0);
    }

    function test_Hybrid_AtomicRotationRequiresBothFactors() public {
        (HybridValidator hybrid, QuantumSafeAccount account, bytes32[16] memory roots) = _hybridFixture();
        bytes32 hash = keccak256("hybrid-rotation");
        bytes32 nextRoot = keccak256("fresh-hybrid-tree");
        bytes memory bad = _hybridSig(hash, roots, 0, 0xb0b, nextRoot);
        vm.prank(address(account));
        assertEq(hybrid.validateSignature(address(account), hash, bad), 1);
        assertEq(hybrid.currentEpoch(address(account)), 1);
        bytes memory good = _hybridSig(hash, roots, 0, ownerPrivateKey, nextRoot);
        vm.prank(address(account));
        assertEq(hybrid.validateSignature(address(account), hash, good), 0);
        assertEq(hybrid.currentEpoch(address(account)), 2);
        assertEq(hybrid.pqPublicKeys(address(account)), nextRoot);
        assertTrue(hybrid.usedLeaves(address(account), 1, 0));
        assertEq(hybrid.totalConsumed(address(account)), 1);
    }

    function test_Hybrid_PersonalSignAndMalformedEcdsa() public {
        (HybridValidator hybrid, QuantumSafeAccount account, bytes32[16] memory roots) = _hybridFixture();
        bytes32 hash = keccak256("hybrid-personal-sign");
        bytes memory sig = _hybridSig(hash, roots, 0, ownerPrivateKey, bytes32(0));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerPrivateKey, keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", hash)));
        bytes memory personal = bytes.concat(abi.encodePacked(r, s, v), _sliceHybridWots(sig));
        assertEq(hybrid.checkSignature(address(account), hash, personal), 0);
        personal[64] = bytes1(uint8(29));
        assertEq(hybrid.checkSignature(address(account), hash, personal), 1);
        assertEq(hybrid.totalConsumed(address(account)), 0);
    }

    function _sliceHybridWots(bytes memory sig) internal pure returns (bytes memory result) {
        result = new bytes(sig.length - 65);
        for (uint256 j; j < result.length; ++j) result[j] = sig[j + 65];
    }

    function test_Hybrid_EcdsaToHybridToPqTimelockedUserOps() public {
        // Hybrid verification + initializing the next validator exceeds the default per-op cost cap.
        paymaster.setCaps(0.002 ether, 1_200_000);
        HybridValidator hybrid = new HybridValidator();
        bytes32[16] memory roots = _merkleOtsRoots();
        bytes memory hybridInit = abi.encode(ownerAddress, hashValidator.computeMerkleRoot(roots));
        QuantumSafeAccount account = factory.createAccount(address(ecdsaValidator), abi.encode(ownerAddress), 30002);
        UserOperation[] memory ops = new UserOperation[](1);
        UserOperation memory op = _ecdsaSponsoredOp(address(account), abi.encodeCall(account.proposeValidatorSwitch, (address(hybrid), hybridInit)));
        op.callGasLimit = 300000;
        _signEcdsaOp(op);
        ops[0] = op;
        entryPoint.handleOps(ops, beneficiary);
        vm.prank(address(entryPoint));
        vm.expectRevert("QuantumSafeAccount: validator switch timelocked");
        account.executeValidatorSwitch(address(hybrid), hybridInit);
        vm.warp(block.timestamp + 24 hours);
        op = _ecdsaSponsoredOp(address(account), abi.encodeCall(account.executeValidatorSwitch, (address(hybrid), hybridInit)));
        op.callGasLimit = 400000;
        _signEcdsaOp(op);
        ops[0] = op;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(account.activeValidator(), address(hybrid));
        // New mode gets a fresh tree, independent from the Hybrid keys.
        bytes32[16] memory pqRoots = _merkleOtsRootsTagged(keccak256("hybrid-to-pq"));
        bytes memory pqInit = abi.encode(hashValidator.computeMerkleRoot(pqRoots));
        op = _pqUserOp(address(account), abi.encodeCall(account.proposeValidatorSwitch, (address(hashValidator), pqInit)));
        op.callGasLimit = 300000;
        op.verificationGasLimit = 650000;
        op.signature = _hybridSig(entryPoint.getUserOpHash(op), roots, 0, ownerPrivateKey, bytes32(0));
        ops[0] = op;
        entryPoint.handleOps(ops, beneficiary);
        vm.warp(block.timestamp + 24 hours);
        op = _pqUserOp(address(account), abi.encodeCall(account.executeValidatorSwitch, (address(hashValidator), pqInit)));
        op.callGasLimit = 400000;
        op.verificationGasLimit = 650000;
        op.signature = _hybridSig(entryPoint.getUserOpHash(op), roots, 1, ownerPrivateKey, bytes32(0));
        ops[0] = op;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(account.activeValidator(), address(hashValidator));
        assertEq(hybrid.totalConsumed(address(account)), 2);
        op = _pqUserOp(address(account), _incrementCallData());
        _signMerkleOpTagged(op, 0, pqRoots, bytes32(0), keccak256("hybrid-to-pq"));
        ops[0] = op;
        entryPoint.handleOps(ops, beneficiary);
        assertEq(target.count(), 1);
    }

    function _nativeBatchData(uint256 count) internal pure returns (bytes memory) {
        address[] memory recipients = new address[](count);
        uint256[] memory values = new uint256[](count);
        bytes[] memory datas = new bytes[](count);
        for (uint256 j; j < count; ++j) {
            recipients[j] = address(uint160(0xb000 + j));
            values[j] = (j + 1) * 0.01 ether;
        }
        return abi.encodeWithSelector(QuantumSafeAccount.executeBatch.selector, recipients, values, datas);
    }

    function _batchOp(address account, bytes memory callData) internal view returns (UserOperation memory op) {
        op = _pqUserOp(account, callData);
        op.paymasterAndData = "";
        op.callGasLimit = 800000;
        op.verificationGasLimit = 650000;
    }

    function _submitBatchOp(UserOperation memory op) internal {
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, beneficiary);
    }

    function test_Batch_PqThreeRecipientsOneLeaf() public {
        (QuantumSafeAccount account, bytes32[16] memory roots) = _deployMerkleAccount(40001);
        vm.deal(address(account), 5 ether);
        UserOperation memory op = _batchOp(address(account), _nativeBatchData(3));
        _signMerkleOp(op, 0, roots, bytes32(0));
        _submitBatchOp(op);
        for (uint256 j; j < 3; ++j) assertEq(address(uint160(0xb000 + j)).balance, (j + 1) * 0.01 ether);
        assertEq(hashValidator.totalConsumed(address(account)), 1);
        assertEq(hashValidator.getRemainingSignatures(address(account)), 15);
    }

    function test_Batch_HybridFourRecipientsOneLeaf() public {
        (HybridValidator hybrid, QuantumSafeAccount account, bytes32[16] memory roots) = _hybridFixture();
        vm.deal(address(account), 5 ether);
        UserOperation memory op = _batchOp(address(account), _nativeBatchData(4));
        op.signature = _hybridSig(entryPoint.getUserOpHash(op), roots, 0, ownerPrivateKey, bytes32(0));
        _submitBatchOp(op);
        for (uint256 j; j < 4; ++j) assertEq(address(uint160(0xb000 + j)).balance, (j + 1) * 0.01 ether);
        assertEq(hybrid.totalConsumed(address(account)), 1);
        assertEq(hybrid.getRemainingSignatures(address(account)), 15);
    }

    function _mixedBatch(QuantumSafeAccount account, BatchTestToken token, address last)
        internal pure returns (bytes memory)
    {
        address[] memory targets = new address[](3);
        uint256[] memory values = new uint256[](3);
        bytes[] memory datas = new bytes[](3);
        targets[0] = address(0xb001); values[0] = 0.1 ether;
        targets[1] = address(token); datas[1] = abi.encodeCall(token.transfer, (address(0xb002), 25));
        targets[2] = last; values[2] = 0.2 ether;
        // account is intentionally unused: preserve exact executeBatch ABI.
        account;
        return abi.encodeWithSelector(QuantumSafeAccount.executeBatch.selector, targets, values, datas);
    }

    function test_Batch_MixedNativeAndTokenOneLeaf() public {
        (QuantumSafeAccount account, bytes32[16] memory roots) = _deployMerkleAccount(40002);
        vm.deal(address(account), 5 ether);
        BatchTestToken token = new BatchTestToken();
        token.mint(address(account), 100);
        UserOperation memory op = _batchOp(address(account), _mixedBatch(account, token, address(0xb003)));
        _signMerkleOp(op, 0, roots, bytes32(0));
        _submitBatchOp(op);
        assertEq(address(0xb001).balance, 0.1 ether);
        assertEq(address(0xb003).balance, 0.2 ether);
        assertEq(token.balanceOf(address(0xb002)), 25);
        assertEq(token.balanceOf(address(account)), 75);
        assertEq(hashValidator.totalConsumed(address(account)), 1);
    }

    function test_Batch_UserOpFailureRollsBackAllTransfersButRetainsValidationLeaf() public {
        (QuantumSafeAccount account, bytes32[16] memory roots) = _deployMerkleAccount(40003);
        vm.deal(address(account), 5 ether);
        BatchTestToken token = new BatchTestToken();
        token.mint(address(account), 100);
        BatchRevertingRecipient rejector = new BatchRevertingRecipient();
        UserOperation memory op = _batchOp(address(account), _mixedBatch(account, token, address(rejector)));
        _signMerkleOp(op, 0, roots, bytes32(0));
        _submitBatchOp(op);
        assertEq(address(0xb001).balance, 0);
        assertEq(token.balanceOf(address(0xb002)), 0);
        assertEq(token.balanceOf(address(account)), 100);
        assertEq(hashValidator.totalConsumed(address(account)), 1, "execution failure retains the validation leaf");
    }

    function test_Batch_RevertReasonBubblesAndNativeTransfersRollback() public {
        QuantumSafeAccount account = factory.createAccount(address(ecdsaValidator), abi.encode(ownerAddress), 40004);
        vm.deal(address(account), 5 ether);
        BatchTestToken token = new BatchTestToken();
        token.mint(address(account), 100);
        BatchRevertingRecipient rejector = new BatchRevertingRecipient();
        bytes memory callData = _mixedBatch(account, token, address(rejector));
        vm.prank(address(entryPoint));
        (bool success, bytes memory reason) = address(account).call(callData);
        assertFalse(success);
        assertEq(reason, abi.encodeWithSignature("Error(string)", "batch recipient rejected"));
        assertEq(address(0xb001).balance, 0);
        assertEq(token.balanceOf(address(account)), 100);
    }

    function test_Batch_EmptyMismatchedAndOverCapRevert() public {
        QuantumSafeAccount account = factory.createAccount(address(ecdsaValidator), abi.encode(ownerAddress), 40005);
        address[] memory targets = new address[](0);
        uint256[] memory values = new uint256[](0);
        bytes[] memory datas = new bytes[](0);
        vm.startPrank(address(entryPoint));
        vm.expectRevert("QuantumSafeAccount: invalid batch size");
        account.executeBatch(targets, values, datas);
        targets = new address[](1);
        vm.expectRevert("QuantumSafeAccount: array lengths mismatch");
        account.executeBatch(targets, values, datas);
        targets = new address[](21); values = new uint256[](21); datas = new bytes[](21);
        vm.expectRevert("QuantumSafeAccount: invalid batch size");
        account.executeBatch(targets, values, datas);
        vm.stopPrank();
    }

    function test_Batch_MaxCapAndUnauthorizedCaller() public {
        QuantumSafeAccount account = factory.createAccount(address(ecdsaValidator), abi.encode(ownerAddress), 40006);
        vm.deal(address(account), 5 ether);
        bytes memory data = _nativeBatchData(20);
        (bool success, bytes memory reason) = address(account).call(data);
        assertFalse(success);
        assertEq(reason, abi.encodeWithSignature("Error(string)", "QuantumSafeAccount: unauthorized execution"));
        vm.prank(address(entryPoint));
        (success, ) = address(account).call(data);
        assertTrue(success);
        assertEq(address(0xb013).balance, 0.2 ether);
    }

    function test_Batch_FalseTokenRollsBackNativeAndNoReturnTokenAccepted() public {
        QuantumSafeAccount account = factory.createAccount(address(ecdsaValidator), abi.encode(ownerAddress), 40007);
        vm.deal(address(account), 5 ether);
        BatchTestToken token = new BatchTestToken();
        token.mint(address(account), 100);
        token.setReturnFalse(true);
        bytes memory data = _mixedBatch(account, token, address(0xb003));
        vm.prank(address(entryPoint));
        (bool success, bytes memory reason) = address(account).call(data);
        assertFalse(success);
        assertEq(reason, abi.encodeWithSignature("Error(string)", "QuantumSafeAccount: token transfer failed"));
        assertEq(address(0xb001).balance, 0);
        token.setReturnFalse(false);
        token.setNoReturn(true);
        vm.prank(address(entryPoint));
        (success, ) = address(account).call(data);
        assertTrue(success);
        assertEq(token.balanceOf(address(0xb002)), 25);
    }

    function _messageHash() internal pure returns (bytes32) {
        return keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n5", "hello"));
    }

    function _messageEcdsa(bytes32 digest) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 ss) = vm.sign(ownerPrivateKey, digest);
        return abi.encodePacked(r, ss, v);
    }

    function _messageWots(bytes32 hash, bytes32[16] memory roots, uint256 index) internal view returns (bytes memory) {
        return abi.encodePacked(index, _signOtsLeaf(index, hash), hashValidator.getMerkleProof(roots, index));
    }

    function test_Eip1271_EcdsaMessageAndTampering() public {
        QuantumSafeAccount account = factory.createAccount(address(ecdsaValidator), abi.encode(ownerAddress), 50001);
        bytes32 hash = _messageHash();
        bytes memory sig = _messageEcdsa(hash);
        assertEq(account.isValidSignature(hash, sig), bytes4(0x1626ba7e));
        assertEq(account.isValidSignature(keccak256("changed message"), sig), bytes4(0xffffffff));
        sig[0] = bytes1(uint8(sig[0]) ^ 1);
        assertEq(account.isValidSignature(hash, sig), bytes4(0xffffffff));
        bytes32 prefixed = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", hash));
        assertEq(account.isValidSignature(hash, _messageEcdsa(prefixed)), bytes4(0x1626ba7e));
    }

    function test_Eip1271_PqRepeatedViewNeverConsumesAndSpentLeafRejects() public {
        (QuantumSafeAccount account, bytes32[16] memory roots) = _deployMerkleAccount(50002);
        bytes32 hash = _messageHash();
        bytes memory sig = _messageWots(hash, roots, 3);
        uint256 epoch = hashValidator.currentEpoch(address(account));
        bytes32 root = hashValidator.pqPublicKeys(address(account));
        for (uint256 i; i < 3; i++) assertEq(account.isValidSignature(hash, sig), bytes4(0x1626ba7e));
        assertFalse(hashValidator.isLeafUsed(address(account), 3));
        assertEq(hashValidator.totalConsumed(address(account)), 0);
        assertEq(hashValidator.currentEpoch(address(account)), epoch);
        assertEq(hashValidator.pqPublicKeys(address(account)), root);
        assertEq(account.isValidSignature(keccak256("changed message"), sig), bytes4(0xffffffff));
        bytes memory changed = bytes.concat(sig);
        changed[35] = bytes1(uint8(changed[35]) ^ 1);
        assertEq(account.isValidSignature(hash, changed), bytes4(0xffffffff));
        assertEq(hashValidator.getRemainingSignatures(address(account)), 16);
        vm.prank(address(account));
        assertEq(hashValidator.validateSignature(address(account), hash, sig), 0);
        assertEq(account.isValidSignature(hash, sig), bytes4(0xffffffff));
        assertEq(hashValidator.totalConsumed(address(account)), 1);
    }

    function test_Eip1271_HybridBothFactorsAndReadOnlyState() public {
        (HybridValidator hybrid, QuantumSafeAccount account, bytes32[16] memory roots) = _hybridFixture();
        bytes32 hash = _messageHash();
        bytes memory sig = _hybridSig(hash, roots, 4, ownerPrivateKey, bytes32(0));
        assertEq(account.isValidSignature(hash, sig), bytes4(0x1626ba7e));
        assertEq(account.isValidSignature(hash, sig), bytes4(0x1626ba7e));
        assertEq(account.isValidSignature(keccak256("changed"), sig), bytes4(0xffffffff));
        assertEq(account.isValidSignature(hash, _hybridSig(hash, roots, 4, 0xb0b, bytes32(0))), bytes4(0xffffffff));
        sig[100] = bytes1(uint8(sig[100]) ^ 1);
        assertEq(account.isValidSignature(hash, sig), bytes4(0xffffffff));
        assertFalse(hybrid.isLeafUsed(address(account), 4));
        assertEq(hybrid.totalConsumed(address(account)), 0);
        assertEq(hybrid.currentEpoch(address(account)), 1);
        assertEq(hybrid.getRemainingSignatures(address(account)), 16);
    }

    function test_Eip1271_MalformedAcrossAllValidatorsReturnsInvalid() public {
        QuantumSafeAccount classical = factory.createAccount(address(ecdsaValidator), abi.encode(ownerAddress), 50003);
        (QuantumSafeAccount pq, ) = _deployMerkleAccount(50004);
        (, QuantumSafeAccount hybrid, ) = _hybridFixture();
        uint256[8] memory lengths = [uint256(0), 1, 64, 65, 89, 2303, 2368, 2402];
        for (uint256 i; i < lengths.length; i++) {
            bytes memory sig = new bytes(lengths[i]);
            assertEq(classical.isValidSignature(_messageHash(), sig), bytes4(0xffffffff));
            assertEq(pq.isValidSignature(_messageHash(), sig), bytes4(0xffffffff));
            assertEq(hybrid.isValidSignature(_messageHash(), sig), bytes4(0xffffffff));
        }
    }

    function test_Eip1271_GrantedSessionKeyRejectedAcrossAllValidators() public {
        QuantumSafeAccount classical = factory.createAccount(address(ecdsaValidator), abi.encode(ownerAddress), 50005);
        (QuantumSafeAccount pq, ) = _deployMerkleAccount(50006);
        (, QuantumSafeAccount hybrid, ) = _hybridFixture();
        QuantumSafeAccount[3] memory accounts = [classical, pq, hybrid];
        bytes32 hash = _messageHash();
        for (uint256 i; i < accounts.length; i++) {
            vm.prank(address(accounts[i]));
            accounts[i].addSessionKey(ownerAddress, uint48(block.timestamp), uint48(block.timestamp + 1 days), 1 ether, 2 ether, address(0));
            bytes memory sig = abi.encodePacked(bytes4(0x5153534b), ownerAddress, _messageEcdsa(hash));
            assertEq(accounts[i].isValidSignature(hash, sig), bytes4(0xffffffff));
        }
    }
}
