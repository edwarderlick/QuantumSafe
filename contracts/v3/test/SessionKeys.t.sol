// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/core/EntryPoint.sol";
import "../src/core/QuantumSafeAccount.sol";
import "../src/factory/QuantumSafeAccountFactory.sol";
import "../src/validators/ECDSAValidator.sol";
import "../src/validators/HashBasedValidator.sol";
import "../src/validators/HybridValidator.sol";
import "../src/validators/WotsPlus.sol";

contract SessionRejectReceiver {
    receive() external payable {
        revert("reject");
    }
}

contract SessionKeysTest is Test {
    EntryPoint ep;
    QuantumSafeAccountFactory factory;
    QuantumSafeAccount account;
    ECDSAValidator classical;
    HashBasedValidator pq;
    HybridValidator hybrid;
    bytes32[64] roots;
    bytes32 constant PUBLIC_SEED = keccak256("v3-public-session-fixture");
    uint256 OWNER_PK;
    uint256 SESSION_PK;
    uint256 OTHER_PK;
    address key;
    address recipient;

    function setUp() public {
        OWNER_PK = vm.createWallet("session-owner").privateKey;
        SESSION_PK = vm.createWallet("session-key").privateKey;
        OTHER_PK = vm.createWallet("session-other").privateKey;
        ep = new EntryPoint();
        factory = new QuantumSafeAccountFactory(ep);
        classical = new ECDSAValidator();
        pq = new HashBasedValidator();
        hybrid = new HybridValidator();
        key = vm.addr(SESSION_PK);
        recipient = makeAddr("session-recipient");
        _newAccount(0);
    }

    function _seed(uint256 leaf, uint256 digit) internal pure returns (bytes32) {
        return keccak256(abi.encode("session-test", leaf, digit));
    }

    function _newAccount(uint256 mode) internal {
        address validator = address(classical);
        bytes memory init = abi.encode(vm.addr(OWNER_PK));
        if (mode != 0) {
            for (uint256 leaf; leaf < 64; ++leaf) {
                bytes32[67] memory seeds;
                for (uint256 digit; digit < 67; ++digit) {
                    seeds[digit] = _seed(leaf, digit);
                }
                roots[leaf] = pq.computePublicKeyRoot(seeds, leaf, PUBLIC_SEED);
            }
            bytes32 root = pq.computeMerkleRoot(roots);
            validator = mode == 1 ? address(pq) : address(hybrid);
            init = mode == 1 ? abi.encode(root) : abi.encode(vm.addr(OWNER_PK), root);
        }
        account = factory.createAccount(validator, init, mode + 100);
        vm.deal(address(account), 10 ether);
    }

    function _op(bytes memory callData) internal view returns (UserOperation memory op) {
        op.sender = address(account);
        op.nonce = ep.getNonce(address(account), 0);
        op.callData = callData;
        op.callGasLimit = 400000;
        op.verificationGasLimit = 2000000;
        op.preVerificationGas = 50000;
        // Fee zero isolates exact native spend-limit boundaries in these tests.
    }

    function _ecdsa(uint256 pk, bytes32 hash) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, hash);
        return abi.encodePacked(r, s, v);
    }

    function _primary(UserOperation memory op, uint256 leaf) internal view {
        bytes32 hash = account.userOpSigningHash(ep.getUserOpHash(op));
        address validator = account.activeValidator();
        if (validator == address(classical)) {
            op.signature = _ecdsa(OWNER_PK, hash);
            return;
        }
        uint8[67] memory digits = pq.computeDigits(hash);
        bytes32[67] memory ots;
        for (uint256 i; i < 67; ++i) {
            bytes32 cur = _seed(leaf, i);
            for (uint8 j; j < digits[i]; ++j) {
                cur = WotsPlus.chain(cur, PUBLIC_SEED, leaf, i, j, 1);
            }
            ots[i] = cur;
        }
        bytes32[6] memory proof = pq.getMerkleProof(roots, leaf);
        bytes memory wots = abi.encodePacked(leaf, PUBLIC_SEED, ots, proof);
        op.signature = validator == address(pq) ? wots : bytes.concat(_ecdsa(OWNER_PK, hash), wots);
    }

    function _digest(UserOperation memory op) internal view returns (bytes32) {
        return keccak256(abi.encode("QUANTUMSAFE_SESSION_V1", block.chainid, address(account), ep.getUserOpHash(op)));
    }

    function _session(UserOperation memory op, uint256 pk) internal view {
        op.signature = abi.encodePacked(bytes4(0x5153534b), vm.addr(pk), _ecdsa(pk, _digest(op)));
    }

    function _submit(UserOperation memory op) internal {
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;
        ep.handleOps(ops, payable(address(0xBEEF)));
    }

    function _grant(uint48 afterTime, uint48 untilTime, uint256 perTx, uint256 total, address target) internal {
        UserOperation memory op =
            _op(abi.encodeCall(account.addSessionKey, (key, afterTime, untilTime, perTx, total, target)));
        _primary(op, 0);
        _submit(op);
    }

    function _defaultGrant() internal {
        _grant(uint48(block.timestamp), uint48(block.timestamp + 1 days), 0.4 ether, 1 ether, address(0));
    }

    function _transfer(address target, uint256 value) internal view returns (UserOperation memory op) {
        op = _op(abi.encodeCall(account.execute, (target, value, bytes(""))));
        _session(op, SESSION_PK);
    }

    function _reject(UserOperation memory op) internal {
        vm.expectRevert("EntryPoint: account signature validation failed");
        _submit(op);
    }

    function test_Session_PqGrantThenTransfersBurnNoFurtherLeaves() public {
        _newAccount(1);
        _defaultGrant();
        assertEq(pq.totalConsumed(address(account)), 1, "primary grant burns one");
        _submit(_transfer(recipient, 0.2 ether));
        _submit(_transfer(recipient, 0.3 ether));
        assertEq(recipient.balance, 0.5 ether);
        assertEq(account.getSessionKey(key).spent, 0.5 ether);
        assertEq(pq.totalConsumed(address(account)), 1);
        assertEq(pq.getRemainingSignatures(address(account)), 63);
    }

    function test_Session_HybridGrantThenTransferBurnsNoFurtherLeaves() public {
        _newAccount(2);
        _defaultGrant();
        _submit(_transfer(recipient, 0.4 ether));
        assertEq(recipient.balance, 0.4 ether);
        assertEq(hybrid.totalConsumed(address(account)), 1);
        assertEq(hybrid.getRemainingSignatures(address(account)), 63);
    }

    function test_Session_TotalLimitAcrossTransfersAndExactBoundary() public {
        _defaultGrant();
        _submit(_transfer(recipient, 0.4 ether));
        _submit(_transfer(recipient, 0.4 ether));
        _reject(_transfer(recipient, 0.3 ether));
        assertEq(account.getSessionKey(key).spent, 0.8 ether);
        _submit(_transfer(recipient, 0.2 ether));
        _reject(_transfer(recipient, 1));
        assertEq(account.getSessionKey(key).spent, 1 ether);
    }

    function test_Session_PerTransactionLimit() public {
        _defaultGrant();
        _reject(_transfer(recipient, 0.4 ether + 1));
        assertEq(account.getSessionKey(key).spent, 0);
    }

    function test_Session_TimeWindowInclusiveBoundaries() public {
        uint48 start = uint48(block.timestamp + 100);
        uint48 end = start + 100;
        _grant(start, end, 0.4 ether, 1 ether, address(0));
        _reject(_transfer(recipient, 1));
        vm.warp(start);
        _submit(_transfer(recipient, 1));
        vm.warp(end);
        _submit(_transfer(recipient, 1));
        vm.warp(end + 1);
        _reject(_transfer(recipient, 1));
    }

    function test_Session_RevokeImmediateAndNoKeyReuse() public {
        _defaultGrant();
        UserOperation memory revoke = _op(abi.encodeCall(account.revokeSessionKey, (key)));
        _primary(revoke, 0);
        _submit(revoke);
        _reject(_transfer(recipient, 1));
        assertFalse(account.getSessionKey(key).active);
        vm.prank(address(ep));
        vm.expectRevert("Session: key already registered");
        account.addSessionKey(key, uint48(block.timestamp), uint48(block.timestamp + 1 days), 1, 1, address(0));
    }

    function test_Session_TargetAllowlist() public {
        _grant(uint48(block.timestamp), uint48(block.timestamp + 1 days), 10, 100, recipient);
        _reject(_transfer(makeAddr("other"), 1));
        _submit(_transfer(recipient, 10));
        assertEq(recipient.balance, 10);
    }

    function test_Session_SelfCallsAndManagementEscalationRejected() public {
        _defaultGrant();
        bytes[5] memory payloads = [
            abi.encodeCall(account.setValidator, (address(classical), abi.encode(vm.addr(SESSION_PK)))),
            abi.encodeCall(account.proposeValidatorSwitch, (address(classical), abi.encode(vm.addr(SESSION_PK)))),
            abi.encodeCall(
                account.addSessionKey,
                (makeAddr("escalated"), uint48(block.timestamp), uint48(block.timestamp + 1 days), 1, 1, address(0))
            ),
            abi.encodeCall(account.revokeSessionKey, (key)),
            bytes("")
        ];
        for (uint256 i; i < payloads.length; ++i) {
            UserOperation memory op = _op(abi.encodeCall(account.execute, (address(account), 0, payloads[i])));
            _session(op, SESSION_PK);
            _reject(op);
        }
        UserOperation memory direct = _op(payloads[2]);
        _session(direct, SESSION_PK);
        _reject(direct);
        direct = _op(payloads[3]);
        _session(direct, SESSION_PK);
        _reject(direct);
        assertTrue(account.getSessionKey(key).active);
    }

    function test_Session_ExternalCalldataAndBatchRejected() public {
        _defaultGrant();
        UserOperation memory op = _op(abi.encodeCall(account.execute, (recipient, 0, hex"095ea7b3")));
        _session(op, SESSION_PK);
        _reject(op);
        address[] memory targets = new address[](1);
        uint256[] memory values = new uint256[](1);
        bytes[] memory datas = new bytes[](1);
        targets[0] = recipient;
        op = _op(abi.encodeCall(account.executeBatch, (targets, values, datas)));
        _session(op, SESSION_PK);
        _reject(op);
    }

    function test_Session_UnregisteredWrongSignerAndWrongDomainRejected() public {
        _defaultGrant();
        UserOperation memory op = _transfer(recipient, 1);
        _session(op, OTHER_PK);
        _reject(op);
        op.signature = abi.encodePacked(bytes4(0x5153534b), key, _ecdsa(OTHER_PK, _digest(op)));
        _reject(op);
        op.signature = abi.encodePacked(bytes4(0x5153534b), key, _ecdsa(SESSION_PK, ep.getUserOpHash(op)));
        _reject(op);
        bytes32 wrongDomain =
            keccak256(abi.encode("QUANTUMSAFE_SESSION_V1", block.chainid + 1, address(account), ep.getUserOpHash(op)));
        op.signature = abi.encodePacked(bytes4(0x5153534b), key, _ecdsa(SESSION_PK, wrongDomain));
        _reject(op);
    }

    function test_Session_MalformedSignaturesAndCanonicalCallData() public {
        _defaultGrant();
        UserOperation memory op = _transfer(recipient, 1);
        uint256[8] memory lengths = [uint256(0), 4, 24, 65, 88, 90, 100, 132];
        for (uint256 i; i < lengths.length; ++i) {
            op.signature = new bytes(lengths[i]);
            _reject(op);
        }
        _session(op, SESSION_PK);
        op.signature[0] = 0x00;
        _reject(op);
        op = _transfer(recipient, 1);
        op.callData = bytes.concat(op.callData, hex"00");
        _session(op, SESSION_PK);
        _reject(op);
        op = _transfer(recipient, 1);
        op.callData[99] = 0x40; // Dynamic offset must be exactly 96, not 64.
        _session(op, SESSION_PK);
        _reject(op);
        op = _transfer(recipient, 1);
        op.callData[4] = 0x01; // Dirty high address bits cannot alias the target.
        _session(op, SESSION_PK);
        _reject(op);
    }

    function test_Session_LowSAndInvalidVRejected() public {
        _defaultGrant();
        UserOperation memory op = _transfer(recipient, 1);
        op.signature[88] = 0x1d;
        _reject(op);
        op = _transfer(recipient, 1);
        for (uint256 i = 56; i < 88; ++i) {
            op.signature[i] = 0xff;
        }
        _reject(op);
    }

    function test_Session_ManagementUnauthorizedAndInvalidPoliciesRejected() public {
        vm.expectRevert("QuantumSafeAccount: unauthorized execution");
        account.addSessionKey(key, 0, 100, 1, 1, address(0));
        vm.expectRevert("QuantumSafeAccount: unauthorized execution");
        account.revokeSessionKey(key);
        vm.startPrank(address(ep));
        vm.expectRevert("Session: invalid key");
        account.addSessionKey(address(0), 0, 100, 1, 1, address(0));
        vm.expectRevert("Session: invalid duration");
        account.addSessionKey(key, 100, 100, 1, 1, address(0));
        vm.expectRevert("Session: invalid duration");
        account.addSessionKey(key, uint48(block.timestamp), uint48(block.timestamp + 31 days), 1, 1, address(0));
        vm.expectRevert("Session: invalid limits");
        account.addSessionKey(key, uint48(block.timestamp), uint48(block.timestamp + 1 days), 0, 1, address(0));
        vm.expectRevert("Session: invalid limits");
        account.addSessionKey(key, uint48(block.timestamp), uint48(block.timestamp + 1 days), 2, 1, address(0));
        vm.expectRevert("Session: self target");
        account.addSessionKey(key, uint48(block.timestamp), uint48(block.timestamp + 1 days), 1, 1, address(account));
        vm.stopPrank();
    }

    function test_Session_GasCannotBypassTotalCapAndFailedValidationDoesNotReserve() public {
        _defaultGrant();
        UserOperation memory op = _transfer(recipient, 1);
        op.maxFeePerGas = 1 ether;
        _session(op, SESSION_PK);
        // Direct validation isolates the account's overflow-safe gas accounting.
        bytes32 hash = ep.getUserOpHash(op);
        vm.prank(address(ep));
        assertEq(account.validateUserOp(op, hash, 0), 1);
        assertEq(account.getSessionKey(key).spent, 0);
        assertEq(account.sessionGasReserved(key), 0);
        op = _transfer(recipient, 0.1 ether);
        op.maxFeePerGas = 1 gwei;
        op.maxPriorityFeePerGas = 1 gwei;
        _session(op, SESSION_PK);
        _submit(op);
        assertEq(account.getSessionKey(key).spent, 0.1 ether);
        assertEq(account.sessionGasReserved(key), 2450000 * 1 gwei);
    }

    function test_Session_FailedExecutionKeepsConservativeSpentAndReplayFails() public {
        _defaultGrant();
        SessionRejectReceiver receiver = new SessionRejectReceiver();
        UserOperation memory op = _transfer(address(receiver), 0.1 ether);
        _submit(op);
        assertEq(address(receiver).balance, 0);
        assertEq(account.getSessionKey(key).spent, 0.1 ether);
        vm.expectRevert("EntryPoint: invalid nonce");
        _submit(op);
        assertEq(account.isValidSignature(ep.getUserOpHash(op), op.signature), bytes4(0xffffffff));
    }
}
