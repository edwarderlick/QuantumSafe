// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/core/EntryPoint.sol";
import "../src/factory/QuantumSafeAccountFactory.sol";
import "../src/validators/ECDSAValidator.sol";
import "../src/validators/HybridValidator.sol";
import "../src/paymasters/BasicPaymaster.sol";
import "./bench/HashBasedValidator16.sol";

contract V3CallTarget {
    uint256 public received;
    address public caller;

    function record(uint256 amount) external payable {
        received += amount;
        caller = msg.sender;
    }
}

contract V3ReentryAccount {
    EntryPoint ep;

    constructor(EntryPoint point) {
        ep = point;
    }

    function validateUserOp(UserOperation calldata, bytes32, uint256) external returns (uint256) {
        UserOperation[] memory empty = new UserOperation[](0);
        ep.handleOps(empty, payable(address(this)));
        return 0;
    }
    receive() external payable {}
}

contract V3Paymaster is IPaymaster {
    EntryPoint ep;
    bool public revertPost;
    uint256 public reserve;

    constructor(EntryPoint point) {
        ep = point;
    }

    function setRevertPost(bool value) external {
        revertPost = value;
    }

    function validatePaymasterUserOp(UserOperation calldata, bytes32, uint256 cost)
        external
        view
        returns (bytes memory, uint256)
    {
        return (abi.encode(cost), 0);
    }

    function postOp(PostOpMode, bytes calldata context, uint256) external {
        require(!revertPost, "fixture postOp revert");
        reserve = abi.decode(context, (uint256));
    }
}

contract V3SecurityTest is Test {
    EntryPoint ep;
    QuantumSafeAccountFactory factory;
    ECDSAValidator ec;
    HashBasedValidator pq;
    HybridValidator hybrid;
    QuantumSafeAccount account;
    uint256 signingIdentity;
    address owner;
    address payable beneficiary;
    bytes32 constant PUBLIC_SEED = keccak256("v3 public fixture salt, not secret material");

    function setUp() public {
        ep = new EntryPoint();
        factory = new QuantumSafeAccountFactory(ep);
        ec = new ECDSAValidator();
        pq = new HashBasedValidator();
        hybrid = new HybridValidator();
        signingIdentity = vm.createWallet("v3 ephemeral signer").privateKey;
        owner = vm.addr(signingIdentity);
        beneficiary = payable(makeAddr("local fee beneficiary"));
        account = factory.createAccount(address(ec), abi.encode(owner), 0);
        vm.deal(address(account), 100 ether);
        vm.deal(address(this), 100 ether);
    }

    function _op(QuantumSafeAccount a, bytes memory callData) internal view returns (UserOperation memory op) {
        op.sender = address(a);
        op.nonce = ep.getNonce(address(a), 0);
        op.callData = callData;
        op.callGasLimit = 600000;
        op.verificationGasLimit = 3000000;
        op.preVerificationGas = 50000;
        op.maxFeePerGas = 1 gwei;
        op.maxPriorityFeePerGas = 1 gwei;
    }

    function _sign(bytes32 digest) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(signingIdentity, digest);
        return abi.encodePacked(r, s, v);
    }

    function _submit(UserOperation memory op) internal {
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;
        ep.handleOps(ops, beneficiary);
    }

    function _seed(uint256 index, uint256 digit, bytes32 tag) internal pure returns (bytes32) {
        // Deterministic PUBLIC TEST vector material only, never a production key generator.
        return keccak256(abi.encode("public test vector", tag, index, digit));
    }

    // Independent reference implementation of the addressed PRF/key/mask construction.
    function _referenceChain(bytes32 x, uint256 index, uint256 digit, uint256 from, uint256 count)
        internal
        pure
        returns (bytes32)
    {
        for (uint256 j = from; j < from + count; ++j) {
            bytes32 adrs = bytes32((index << 96) | (digit << 64) | (j << 32));
            bytes32 key = keccak256(abi.encode(uint256(3), PUBLIC_SEED, adrs));
            bytes32 mask = keccak256(abi.encode(uint256(3), PUBLIC_SEED, bytes32(uint256(adrs) | 1)));
            x = keccak256(abi.encode(uint256(0), key, x ^ mask));
        }
        return x;
    }

    // External test helpers reset EVM scratch memory per OTS key, matching client generation.
    function referenceLeaf(uint256 k, bytes32 tag) external pure returns (bytes32) {
        bytes32[67] memory endpoints;
        for (uint256 i; i < 67; ++i) {
            endpoints[i] = _referenceChain(_seed(k, i, tag), k, i, 0, 15);
        }
        return keccak256(abi.encode(PUBLIC_SEED, k, endpoints));
    }

    function referenceOts(bytes32 digest, uint256 index, bytes32 tag) external view returns (bytes32[67] memory ots) {
        uint8[67] memory digits = pq.computeDigits(digest);
        for (uint256 i; i < 67; ++i) {
            ots[i] = _referenceChain(_seed(index, i, tag), index, i, 0, digits[i]);
        }
    }

    function _tree(bytes32 tag) internal view returns (bytes32[64] memory leaves) {
        for (uint256 k; k < 64; ++k) {
            leaves[k] = this.referenceLeaf(k, tag);
        }
    }

    function _sig(bytes32 digest, bytes32[64] memory leaves, uint256 index, bytes32 tag, bytes32 next)
        internal
        view
        returns (bytes memory)
    {
        if (next != bytes32(0)) digest = keccak256(abi.encode(digest, next));
        bytes32[67] memory ots = this.referenceOts(digest, index, tag);
        bytes memory sig = abi.encodePacked(index, PUBLIC_SEED, ots, pq.getMerkleProof(leaves, index));
        return next == bytes32(0) ? sig : bytes.concat(sig, abi.encode(next));
    }

    function test_DomainsRejectLoginAsUserOpAndUserOpAsLogin() public {
        UserOperation memory op = _op(account, abi.encodeCall(account.execute, (makeAddr("payee"), 1, bytes(""))));
        bytes32 raw = ep.getUserOpHash(op);
        bytes memory message = _sign(account.messageSigningHash(raw));
        assertEq(account.isValidSignature(raw, message), bytes4(0x1626ba7e));
        op.signature = message;
        vm.expectRevert("EntryPoint: account signature validation failed");
        _submit(op);
        op.signature = _sign(account.userOpSigningHash(raw));
        assertEq(account.isValidSignature(raw, op.signature), bytes4(0xffffffff));
        _submit(op);
    }

    function test_DomainsBindChainAccountAndEntryPoint() public {
        bytes32 input = keccak256("login input");
        bytes memory sig = _sign(account.messageSigningHash(input));
        QuantumSafeAccount other = factory.createAccount(address(ec), abi.encode(owner), 1);
        assertEq(other.isValidSignature(input, sig), bytes4(0xffffffff));
        vm.chainId(block.chainid + 1);
        assertEq(account.isValidSignature(input, sig), bytes4(0xffffffff));
        EntryPoint otherEp = new EntryPoint();
        QuantumSafeAccount a = new QuantumSafeAccount(otherEp);
        a.initialize(address(ec), abi.encode(owner));
        assertTrue(a.userOpSigningHash(input) != account.userOpSigningHash(input));
    }

    function test_RejectsZeroBeneficiaryAndGasEdges() public {
        UserOperation memory op = _op(account, bytes(""));
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;
        vm.expectRevert("EntryPoint: zero beneficiary");
        ep.handleOps(ops, payable(address(0)));
        op.callGasLimit = type(uint256).max;
        vm.expectRevert("EntryPoint: gas field too large");
        _submit(op);
        op = _op(account, bytes(""));
        op.paymasterAndData = hex"01";
        vm.expectRevert("EntryPoint: malformed paymaster data");
        _submit(op);
        op.paymasterAndData = abi.encodePacked(address(0));
        vm.expectRevert("EntryPoint: invalid paymaster");
        _submit(op);
        op = _op(account, bytes(""));
        op.maxPriorityFeePerGas = op.maxFeePerGas + 1;
        vm.expectRevert("EntryPoint: priority exceeds fee");
        _submit(op);
        op = _op(account, bytes(""));
        op.verificationGasLimit = 0;
        vm.expectRevert("EntryPoint: zero gas limit");
        _submit(op);
        op = _op(account, bytes(""));
        op.sender = makeAddr("undeployed");
        vm.expectRevert("EntryPoint: sender not deployed");
        _submit(op);
    }

    function test_HandleOpsGuardBlocksNestedValidation() public {
        V3ReentryAccount a = new V3ReentryAccount(ep);
        ep.depositTo{value: 1 ether}(address(a));
        UserOperation memory op = _op(QuantumSafeAccount(payable(address(a))), bytes(""));
        vm.expectRevert("EntryPoint: reentrant");
        _submit(op);
        assertEq(ep.getNonce(address(a), 0), 0);
        assertEq(ep.balanceOf(address(a)), 1 ether);
    }

    function test_PrefundReservationAndPostOpRollback() public {
        V3Paymaster pm = new V3Paymaster(ep);
        ep.depositTo{value: 1 ether}(address(pm));
        UserOperation memory op = _op(account, bytes(""));
        op.paymasterAndData = abi.encodePacked(address(pm));
        op.signature = _sign(account.userOpSigningHash(ep.getUserOpHash(op)));
        uint256 beforeBalance = ep.balanceOf(address(pm));
        _submit(op);
        uint256 charged = beforeBalance - ep.balanceOf(address(pm));
        assertGt(charged, 0);
        assertEq(charged, ep.balanceOf(beneficiary));
        assertEq(
            pm.reserve(), (op.callGasLimit + op.verificationGasLimit * 3 + op.preVerificationGas) * op.maxFeePerGas
        );
        op.nonce++;
        op.signature = _sign(account.userOpSigningHash(ep.getUserOpHash(op)));
        pm.setRevertPost(true);
        uint256 deposit = ep.balanceOf(address(pm));
        vm.expectRevert("fixture postOp revert");
        _submit(op);
        assertEq(ep.balanceOf(address(pm)), deposit);
        assertEq(ep.getNonce(address(account), 0), 1);
    }

    function test_64KeysSaltedValidTamperedReusedAndLastRotation() public {
        bytes32 tag = keccak256("batch A");
        bytes32[64] memory leaves = _tree(tag);
        QuantumSafeAccount a = factory.createAccount(address(pq), abi.encode(pq.computeMerkleRoot(leaves)), 10);
        for (uint256 index; index < 63; ++index) {
            bytes32 digest = keccak256(abi.encode("operation fixture", index));
            bytes memory sig = _sig(digest, leaves, index, tag, bytes32(0));
            if (index == 0) {
                bytes memory tampered = bytes.concat(sig);
                tampered[70] ^= bytes1(uint8(1));
                vm.prank(address(a));
                assertEq(pq.validateSignature(address(a), digest, tampered), 1);
                assertEq(pq.totalConsumed(address(a)), 0);
            }
            vm.prank(address(a));
            assertEq(pq.validateSignature(address(a), digest, sig), 0);
            vm.prank(address(a));
            assertEq(pq.validateSignature(address(a), digest, sig), 1);
        }
        assertEq(pq.getRemainingSignatures(address(a)), 1);
        bytes32 lastHash = keccak256("last operation");
        bytes memory normal = _sig(lastHash, leaves, 63, tag, bytes32(0));
        vm.prank(address(a));
        assertEq(pq.validateSignature(address(a), lastHash, normal), 1);
        bytes32 next = keccak256("fresh batch commitment fixture");
        bytes memory rotating = _sig(lastHash, leaves, 63, tag, next);
        vm.prank(address(a));
        assertEq(pq.validateSignature(address(a), lastHash, rotating), 0);
        assertTrue(pq.usedLeaves(address(a), 1, 63));
        assertEq(pq.totalConsumed(address(a)), 64);
        assertEq(pq.getRemainingSignatures(address(a)), 64);
        assertEq(pq.currentEpoch(address(a)), 2);
        assertEq(pq.pqPublicKeys(address(a)), next);
    }

    function test_RecoveryReplacementClearAndRetiredRoots() public {
        bytes32 tag = keccak256("recovery batch");
        bytes32[64] memory leaves = _tree(tag);
        bytes32 root = pq.computeMerkleRoot(leaves);
        QuantumSafeAccount a = factory.createAccount(address(pq), abi.encode(keccak256("daily")), 12);
        vm.prank(address(a));
        pq.setRecoveryRoot(root);
        bytes32 next = keccak256("new daily");
        bytes32 digest = keccak256(
            abi.encode("QUANTUMSAFE_RECOVERY_V3", block.chainid, address(pq), address(a), uint256(1), uint256(1), next)
        );
        bytes memory sig = _sig(digest, leaves, 0, tag, bytes32(0));
        vm.prank(address(a));
        pq.setRecoveryRoot(keccak256("replacement recovery"));
        vm.expectRevert("HashBasedValidator: invalid recovery signature");
        pq.recoverMerkleRoot(address(a), next, sig);
        vm.prank(address(a));
        vm.expectRevert("HashBasedValidator: recovery root already used");
        pq.setRecoveryRoot(root);
        vm.prank(address(a));
        pq.clearRecoveryRoot();
        assertEq(pq.recoveryEpochs(address(a)), 3);
        vm.expectRevert("HashBasedValidator: no recovery root");
        pq.recoverMerkleRoot(address(a), next, sig);
        vm.prank(address(a));
        vm.expectRevert("HashBasedValidator: recovery root already used");
        pq.setRecoveryRoot(root);
    }

    function test_RecoveryCannotBeReinstalledAsDailyRoot() public {
        QuantumSafeAccount a = factory.createAccount(address(pq), abi.encode(keccak256("daily root")), 13);
        bytes32 recoveryRoot = keccak256("offline recovery root");
        vm.prank(address(a));
        pq.setRecoveryRoot(recoveryRoot);
        vm.prank(address(a));
        pq.clearRecoveryRoot();
        vm.prank(address(a));
        vm.expectRevert("HashBasedValidator: root already used");
        pq.rotateKey(recoveryRoot);
    }

    function test_FactoryAllProtectionModesAndSwitchTimelock() public {
        address[3] memory validators = [address(ec), address(pq), address(hybrid)];
        bytes32 root = keccak256("independent fixture root");
        for (uint256 i; i < 3; ++i) {
            bytes memory init = i == 0 ? abi.encode(owner) : i == 1 ? abi.encode(root) : abi.encode(owner, root);
            address predicted = factory.getAddress(validators[i], init, i + 20);
            QuantumSafeAccount a = factory.createAccount(validators[i], init, i + 20);
            assertEq(address(a), predicted);
            assertEq(a.activeValidator(), validators[i]);
            assertEq(address(factory.createAccount(validators[i], init, i + 20)), address(a));
            (address pending,,) = a.pendingValidatorSwitch();
            assertEq(pending, address(0));
            address next = i == 0 ? address(pq) : address(ec);
            bytes memory nextInit = i == 0 ? abi.encode(root) : abi.encode(owner);
            vm.prank(address(ep));
            a.proposeValidatorSwitch(next, nextInit);
            vm.prank(address(ep));
            vm.expectRevert("QuantumSafeAccount: validator switch timelocked");
            a.executeValidatorSwitch(next, nextInit);
            vm.warp(block.timestamp + 24 hours);
            vm.prank(address(ep));
            a.executeValidatorSwitch(next, nextInit);
            assertEq(a.activeValidator(), next);
        }
    }

    function test_GenericContractCallsAndBatchNoOriginRestriction() public {
        V3CallTarget t = new V3CallTarget();
        UserOperation memory op =
            _op(account, abi.encodeCall(account.execute, (address(t), 1 ether, abi.encodeCall(t.record, (7)))));
        op.signature = _sign(account.userOpSigningHash(ep.getUserOpHash(op)));
        _submit(op);
        assertEq(t.received(), 7);
        assertEq(t.caller(), address(account));
        address[] memory targets = new address[](2);
        targets[0] = address(t);
        targets[1] = address(t);
        uint256[] memory values = new uint256[](2);
        values[0] = 2;
        values[1] = 3;
        bytes[] memory data = new bytes[](2);
        data[0] = abi.encodeCall(t.record, (11));
        data[1] = abi.encodeCall(t.record, (13));
        op = _op(account, abi.encodeCall(account.executeBatch, (targets, values, data)));
        op.signature = _sign(account.userOpSigningHash(ep.getUserOpHash(op)));
        _submit(op);
        assertEq(t.received(), 31);
        assertEq(address(t).balance, 1 ether + 5);
    }

    function test_ZeroAddressesAndBounds() public {
        vm.expectRevert("QuantumSafeAccount: invalid EntryPoint");
        new QuantumSafeAccount(IEntryPoint(address(0)));
        vm.expectRevert("AccountFactory: invalid EntryPoint");
        new QuantumSafeAccountFactory(IEntryPoint(address(0)));
        vm.expectRevert("AccountFactory: invalid validator");
        factory.createAccount(address(0), "", 99);
        vm.prank(address(ep));
        vm.expectRevert("QuantumSafeAccount: zero target");
        account.execute(address(0), 0, "");
        vm.expectRevert("EntryPoint: zero withdrawal address");
        ep.withdrawTo(payable(address(0)), 0);
        vm.expectRevert("EntryPoint: zero deposit account");
        ep.depositTo(address(0));
        vm.expectRevert("HashBasedValidator: invalid leaf");
        pq.isLeafUsed(address(account), 64);
    }

    function testFuzz_MessageSignaturesNeverAuthorizeUserOps(bytes32 message) public {
        UserOperation memory op = _op(account, bytes(""));
        op.signature = _sign(account.messageSigningHash(message));
        vm.prank(address(ep));
        assertEq(account.validateUserOp(op, message, 0), 1);
    }

    function testFuzz_MalformedEcdsaSignature(bytes memory signature, bytes32 digest) public view {
        vm.assume(signature.length != 65);
        assertEq(account.isValidSignature(digest, signature), bytes4(0xffffffff));
    }

    function testFuzz_NativeAmounts(uint96 amount) public {
        address target = makeAddr("amount target");
        vm.deal(address(account), uint256(amount) + 1 ether);
        UserOperation memory op = _op(account, abi.encodeCall(account.execute, (target, uint256(amount), bytes(""))));
        op.signature = _sign(account.userOpSigningHash(ep.getUserOpHash(op)));
        _submit(op);
        assertEq(target.balance, uint256(amount));
    }

    function testFuzz_AddressedChainComposition(bytes32 input, uint8 start, uint8 steps, uint8 leaf, uint8 digit)
        public
        pure
    {
        start = uint8(bound(start, 0, 15));
        steps = uint8(bound(steps, 0, 15 - start));
        leaf %= 64;
        digit %= 67;
        bytes32 expectedValue = _referenceChain(input, leaf, digit, start, steps);
        assertEq(WotsPlus.chain(input, PUBLIC_SEED, leaf, digit, start, steps), expectedValue);
        assertEq(
            WotsPlus.chain(
                WotsPlus.chain(input, PUBLIC_SEED, leaf, digit, 0, start), PUBLIC_SEED, leaf, digit, start, steps
            ),
            WotsPlus.chain(input, PUBLIC_SEED, leaf, digit, 0, start + steps)
        );
    }

    function testFuzz_WotsTamperingDoesNotConsume(uint16 offset, bytes32 digest) public {
        bytes32 tag = keccak256("tamper fixture");
        bytes32[64] memory leaves;
        for (uint256 k; k < 64; ++k) {
            leaves[k] = keccak256(abi.encode("opaque unused fixture leaf", k));
        }
        leaves[0] = this.referenceLeaf(0, tag);
        QuantumSafeAccount a = factory.createAccount(address(pq), abi.encode(pq.computeMerkleRoot(leaves)), 40);
        bytes memory sig = _sig(digest, leaves, 0, tag, bytes32(0));
        sig[64 + uint256(offset) % 2144] ^= bytes1(uint8(1));
        vm.prank(address(a));
        assertEq(pq.validateSignature(address(a), digest, sig), 1);
        assertEq(pq.totalConsumed(address(a)), 0);
    }

    function test_SecurityChangeEvents() public {
        bytes32 root = keccak256("event batch");
        bytes memory init = abi.encode(root);
        vm.expectEmit(true, true, false, true, address(account));
        emit QuantumSafeAccount.ValidatorSwitchProposed(
            address(ec), address(pq), keccak256(init), uint64(block.timestamp + 24 hours)
        );
        vm.prank(address(ep));
        account.proposeValidatorSwitch(address(pq), init);
        vm.expectEmit(true, false, false, true, address(account));
        emit QuantumSafeAccount.ValidatorSwitchCanceled(address(pq));
        vm.prank(address(ep));
        account.cancelValidatorSwitch();
        vm.prank(address(ep));
        account.proposeValidatorSwitch(address(pq), init);
        vm.warp(block.timestamp + 24 hours);
        vm.expectEmit(true, true, false, true, address(account));
        emit QuantumSafeAccount.ValidatorSwitched(address(ec), address(pq));
        vm.prank(address(ep));
        account.executeValidatorSwitch(address(pq), init);
        bytes32 next = keccak256("event reseed");
        vm.expectEmit(true, true, true, true, address(pq));
        emit HashBasedValidator.PQKeyRotated(address(account), root, next);
        vm.prank(address(account));
        pq.rotateKey(next);
        bytes32 recovery = keccak256("event recovery");
        vm.expectEmit(true, true, false, true, address(pq));
        emit HashBasedValidator.RecoveryRootSet(address(account), recovery, 1);
        vm.prank(address(account));
        pq.setRecoveryRoot(recovery);
        vm.expectEmit(true, true, false, true, address(pq));
        emit HashBasedValidator.RecoveryRootCleared(address(account), recovery, 2);
        vm.prank(address(account));
        pq.clearRecoveryRoot();
    }

    function test_GasComparisonEcdsaWots16Wots64() public {
        bytes32 tag = keccak256("gas comparison");
        bytes32[64] memory leaves = _tree(tag);
        bytes32[16] memory small;
        for (uint256 i; i < 16; ++i) {
            small[i] = leaves[i];
        }
        HashBasedValidator16 sixteen = new HashBasedValidator16();
        bytes32 root64 = pq.computeMerkleRoot(leaves);
        bytes32 root16 = sixteen.computeMerkleRoot(small);
        QuantumSafeAccount a = factory.createAccount(address(pq), abi.encode(root64), 30);
        QuantumSafeAccount b = factory.createAccount(address(sixteen), abi.encode(root16), 31);
        bytes32 digest = keccak256("same gas benchmark digest");
        bytes memory sig64 = _sig(digest, leaves, 0, tag, bytes32(0));
        bytes memory sig16 = new bytes(2336);
        for (uint256 i; i < 2208; ++i) {
            sig16[i] = sig64[i];
        }
        bytes32[4] memory proof = sixteen.getMerkleProof(small, 0);
        for (uint256 i; i < 4; ++i) {
            for (uint256 j; j < 32; ++j) {
                sig16[2208 + i * 32 + j] = proof[i][j];
            }
        }
        bytes memory sigEc = _sign(digest);
        vm.prank(address(account));
        uint256 beforeGas = gasleft();
        assertEq(ec.validateSignature(address(account), digest, sigEc), 0);
        uint256 gasEc = beforeGas - gasleft();
        vm.prank(address(b));
        beforeGas = gasleft();
        assertEq(sixteen.validateSignature(address(b), digest, sig16), 0);
        uint256 gas16 = beforeGas - gasleft();
        vm.prank(address(a));
        beforeGas = gasleft();
        assertEq(pq.validateSignature(address(a), digest, sig64), 0);
        uint256 gas64 = beforeGas - gasleft();
        emit log_named_uint("ECDSA validation gas (local call scope)", gasEc);
        emit log_named_uint("WOTS+ 16 validation gas (same salted implementation)", gas16);
        emit log_named_uint("WOTS+ 64 validation gas (same salted implementation)", gas64);
        emit log_named_uint("64-key minus 16-key validation gas", gas64 - gas16);
        assertGt(gas64, gasEc);
        assertEq(pq.SIGNATURE_BYTES(), 2400);
        assertEq(sixteen.SIGNATURE_BYTES(), 2336);
    }
}

