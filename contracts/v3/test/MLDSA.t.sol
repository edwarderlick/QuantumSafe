// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "forge-std/Test.sol";
import "../src/validators/MLDSAValidator.sol";
import "../src/validators/HybridMLDSAValidator.sol";
import "../src/vendor/fireblocks/IMLDSAVerifier.sol";
import "../src/core/QuantumSafeAccount.sol";
import "../src/core/EntryPoint.sol";
import "../src/factory/QuantumSafeAccountFactory.sol";
import "../src/validators/ECDSAValidator.sol";
import "../src/paymasters/BasicPaymaster.sol";

contract MLDSATest is Test {
    IMLDSAVerifier verifier;
    MLDSAValidator validator;
    HybridMLDSAValidator hybrid;
    QuantumSafeAccount account;
    EntryPoint ep;
    string fixture;
    bytes key;
    bytes otherKey;
    address owner;
    uint256 ownerKey;
    bytes32 constant HASH = bytes32(uint256(type(uint256).max / 15)); // 0x11...

    function setUp() public {
        vm.chainId(19480);
        fixture = vm.readFile("test/fixtures/mldsa/noble.json");
        key = vm.parseJsonBytes(fixture,".key.expandedKey");
        otherKey = vm.parseJsonBytes(fixture,".otherKey.expandedKey");
        address helper = makeAddr("mldsa-helper");
        vm.etch(helper, vm.parseBytes(string.concat("0x", vm.readFile("src/vendor/fireblocks/f1600_170.hex"))));
        bytes memory verifierCode=abi.encodePacked(vm.getCode("out/MLDSA44Verifier.sol/MLDSA44Verifier.json"),abi.encode(helper));
        address deployed;
        assembly ("memory-safe") { deployed := create(0,add(verifierCode,32),mload(verifierCode)) }
        require(deployed!=address(0),"verifier deployment failed");
        verifier=IMLDSAVerifier(deployed);
        validator = new MLDSAValidator(address(verifier));
        hybrid = new HybridMLDSAValidator(address(verifier));
        ownerKey = vm.createWallet("MLDSA-recovery-owner-fixture").privateKey;
        owner = vm.addr(ownerKey);
        EntryPoint implementation = new EntryPoint();
        ep = EntryPoint(payable(address(0x2001)));
        vm.etch(address(ep),address(implementation).code);
        vm.store(address(ep),bytes32(uint256(2)),bytes32(uint256(1))); // constructor's reentrancy guard
        QuantumSafeAccount template = new QuantumSafeAccount(IEntryPoint(address(ep)));
        account = QuantumSafeAccount(payable(address(0x1001)));
        vm.etch(address(account),address(template).code);
        account.initialize(address(validator),abi.encode(owner,key));
    }

    function _sig(string memory name) internal view returns (bytes memory) { return vm.parseJsonBytes(fixture,string.concat(".key.",name)); }
    function _ownerSig(bytes32 digest) internal view returns(bytes memory) {
        (uint8 v,bytes32 r,bytes32 s) = vm.sign(ownerKey,digest);
        return abi.encodePacked(r,s,v);
    }

    function testNobleFips204SignatureAndGas() public {
        bytes memory signature=_sig("rawSignature");
        address pointer=validator.publicKeys(address(account));
        uint256 start=gasleft();
        assertTrue(verifier.verify(pointer,abi.encodePacked(HASH),signature));
        emit log_named_uint("Shanghai verifier including cold public-key load",start-gasleft());
        assertLt(address(verifier).code.length,24577,"verifier exceeds EIP-170");
    }
    function testTamperedSignatureAndWrongKeyFail() public {
        bytes memory sig=_sig("rawSignature");
        sig[40]^=0x01;
        assertEq(validator.checkSignature(address(account),HASH,sig),1);
        assertEq(validator.checkSignature(address(account),HASH,vm.parseJsonBytes(fixture,".otherKey.rawSignature")),1);
    }
    function testMessageAndUserOpDomainSeparation() public {
        bytes32 userHash=account.userOpSigningHash(HASH);
        assertEq(validator.checkSignature(address(account),userHash,_sig("userOpSignature")),0);
        assertEq(validator.checkSignature(address(account),userHash,_sig("messageSignature")),1);
        assertEq(account.isValidSignature(HASH,_sig("messageSignature")),bytes4(0x1626ba7e));
        assertEq(account.isValidSignature(HASH,_sig("userOpSignature")),bytes4(0xffffffff));
    }
    function testHybridRequiresBothFactors() public {
        vm.prank(address(account)); hybrid.initAccount(address(account),abi.encode(owner,key));
        bytes memory pq=_sig("rawSignature");
        bytes memory valid=abi.encodePacked(_ownerSig(HASH),pq);
        assertEq(hybrid.checkSignature(address(account),HASH,valid),0);
        valid[0]^=0x01;
        assertEq(hybrid.checkSignature(address(account),HASH,valid),1);
        valid=abi.encodePacked(_ownerSig(HASH),vm.parseJsonBytes(fixture,".otherKey.rawSignature"));
        assertEq(hybrid.checkSignature(address(account),HASH,valid),1);
        assertEq(hybrid.checkSignature(address(account),HASH,pq),1);
        assertEq(hybrid.checkSignature(address(account),HASH,_ownerSig(HASH)),1);
    }
    function testOwnerRotationHasFullTimelockAndOldKeyStops() public {
        vm.prank(owner);validator.proposeKeyRotation(address(account),keccak256(otherKey));
        vm.expectRevert(MLDSAValidator.RotationNotReady.selector);
        vm.prank(owner);validator.executeKeyRotation(address(account),otherKey);
        vm.warp(block.timestamp+24 hours);
        vm.prank(owner);validator.executeKeyRotation(address(account),otherKey);
        assertEq(validator.checkSignature(address(account),HASH,_sig("rawSignature")),1);
        assertEq(validator.checkSignature(address(account),HASH,vm.parseJsonBytes(fixture,".otherKey.rawSignature")),0);
    }
    function testImmediateRotationOnlyAccountAndCancelsRecovery() public {
        vm.expectRevert(MLDSAValidator.InactiveValidator.selector);
        vm.prank(owner);validator.rotateKey(otherKey);
        vm.prank(owner);validator.proposeKeyRotation(address(account),keccak256(otherKey));
        vm.prank(address(account));validator.rotateKey(otherKey);
        (,uint64 ready)=validator.pendingRotations(address(account));assertEq(ready,0);
        assertEq(validator.publicKeyHashes(address(account)),keccak256(otherKey));
    }
    function testCreateBothTypesAndSwitchTimelock() public {
        QuantumSafeAccountFactory factory=new QuantumSafeAccountFactory(IEntryPoint(address(ep)));
        for(uint256 i;i<2;i++) {
            address module=i==0?address(validator):address(hybrid);
            QuantumSafeAccount created=QuantumSafeAccount(payable(factory.createAccount(module,abi.encode(owner,key),i)));
            assertEq(created.activeValidator(),module);
            ECDSAValidator classical=new ECDSAValidator();
            bytes memory init=abi.encode(owner);
            vm.prank(address(created));created.proposeValidatorSwitch(address(classical),init);
            vm.expectRevert();vm.prank(address(created));created.executeValidatorSwitch(address(classical),init);
            vm.warp(block.timestamp+24 hours);
            vm.prank(address(created));created.executeValidatorSwitch(address(classical),init);
            assertEq(created.activeValidator(),address(classical));
            vm.prank(address(created));created.proposeValidatorSwitch(module,abi.encode(owner,key));
            vm.expectRevert();vm.prank(address(created));created.executeValidatorSwitch(module,abi.encode(owner,key));
            vm.warp(block.timestamp+24 hours);
            vm.prank(address(created));created.executeValidatorSwitch(module,abi.encode(owner,key));
            assertEq(created.activeValidator(),module);
        }
    }
    function _op(bool hybridMode) internal view returns(UserOperation memory op) {
        op.sender=address(account);
        op.callData=vm.parseJsonBytes(fixture,".callData");
        op.callGasLimit=100000;op.verificationGasLimit=hybridMode?1600000:1500000;op.preVerificationGas=100000;
        op.maxFeePerGas=1 gwei;op.maxPriorityFeePerGas=1 gwei;
        op.signature=hybridMode?abi.encodePacked(_ownerSig(account.userOpSigningHash(ep.getUserOpHash(op))),_sig("hybridUserOpSignature")):_sig("fullUserOpSignature");
    }
    function testFullUserOpAndNonceReplay() public {
        vm.deal(address(account),1 ether);
        UserOperation[] memory ops=new UserOperation[](1);ops[0]=_op(false);
        assertEq(ep.getUserOpHash(ops[0]),vm.parseJsonBytes32(fixture,".userOpHash"));
        uint256 start=gasleft();ep.handleOps(ops,payable(owner));
        emit log_named_uint("ML-DSA full handleOps execution gas",start-gasleft());
        vm.expectRevert();ep.handleOps(ops,payable(owner));
    }
    function testFullHybridUserOp() public {
        vm.prank(address(account));account.proposeValidatorSwitch(address(hybrid),abi.encode(owner,key));
        vm.warp(block.timestamp+24 hours);
        vm.prank(address(account));account.executeValidatorSwitch(address(hybrid),abi.encode(owner,key));
        vm.deal(address(account),1 ether);
        UserOperation[] memory ops=new UserOperation[](1);ops[0]=_op(true);
        uint256 start=gasleft();ep.handleOps(ops,payable(owner));
        emit log_named_uint("Hybrid ML-DSA full handleOps execution gas",start-gasleft());
        bytes32 messageHash=account.messageSigningHash(HASH);
        assertEq(account.isValidSignature(HASH,abi.encodePacked(_ownerSig(messageHash),_sig("messageSignature"))),bytes4(0x1626ba7e));
        assertEq(account.isValidSignature(HASH,abi.encodePacked(_ownerSig(HASH),_sig("messageSignature"))),bytes4(0xffffffff));
    }
    function testRotationAuthenticatedByCurrentKeyUserOp() public {
        address fixedModule=address(0x4001);
        vm.etch(fixedModule,address(validator).code);
        vm.prank(address(account));account.proposeValidatorSwitch(fixedModule,abi.encode(owner,key));
        vm.warp(block.timestamp+24 hours);
        vm.prank(address(account));account.executeValidatorSwitch(fixedModule,abi.encode(owner,key));
        vm.deal(address(account),1 ether);
        UserOperation[] memory ops=new UserOperation[](1);ops[0]=_op(false);
        ops[0].callData=vm.parseJsonBytes(fixture,".rotationCallData");ops[0].callGasLimit=6000000;ops[0].preVerificationGas=450000;
        ops[0].signature=_sig("rotationSignature");
        assertEq(ep.getUserOpHash(ops[0]),vm.parseJsonBytes32(fixture,".rotationOpHash"));
        ep.handleOps(ops,payable(owner));
        MLDSAValidator installed=MLDSAValidator(fixedModule);
        assertEq(installed.publicKeyHashes(address(account)),keccak256(otherKey));
        assertEq(installed.checkSignature(address(account),HASH,_sig("rawSignature")),1);
    }
    function testPaymasterAcceptsBothVerificationGasLimitsWithinExistingCaps() public {
        QuantumSafeAccountFactory factory=new QuantumSafeAccountFactory(IEntryPoint(address(ep)));
        BasicPaymaster paymaster=new BasicPaymaster(IEntryPoint(address(ep)),address(this),factory);
        paymaster.setSponsoredAccount(address(account),true);
        vm.deal(address(this),1 ether);paymaster.deposit{value:0.1 ether}();
        UserOperation memory op=_op(false);
        for(uint256 i;i<2;i++) {
            op.verificationGasLimit=i==0?1500000:1600000;
            uint256 required=op.callGasLimit+3*op.verificationGasLimit+op.preVerificationGas;
            assertLe(required,paymaster.maxSponsoredGas());
            vm.prank(address(ep));(,uint256 validation)=paymaster.validatePaymasterUserOp(op,HASH,0.0001 ether);
            assertEq(validation,0);
            uint256 excessiveCost=paymaster.maxOpCost()+1;
            vm.prank(address(ep));(,validation)=paymaster.validatePaymasterUserOp(op,HASH,excessiveCost);
            assertEq(validation,1,"monetary caps must still apply");
        }
    }
    function testFuzzTamperedSignature(uint16 offset,uint8 mask) public {
        vm.assume(mask!=0);
        bytes memory sig=_sig("rawSignature");sig[uint256(offset)%2420]^=bytes1(mask);
        assertEq(validator.checkSignature(address(account),HASH,sig),1);
    }
    function testFuzzOtherAccountCannotInitialize(address caller) public {
        vm.assume(caller!=address(account));
        vm.expectRevert(MLDSAValidator.Unauthorized.selector);
        vm.prank(caller);validator.initAccount(address(account),abi.encode(owner,key));
    }
    function testRecoveryDisabledThroughCurrentMlDsaUserOp() public {
        address fixedModule=address(0x4001);
        vm.etch(fixedModule,address(validator).code);
        vm.prank(address(account));account.proposeValidatorSwitch(fixedModule,abi.encode(owner,key));
        vm.warp(block.timestamp+24 hours);
        vm.prank(address(account));account.executeValidatorSwitch(fixedModule,abi.encode(owner,key));
        vm.deal(address(account),1 ether);
        UserOperation[] memory ops=new UserOperation[](1);ops[0]=_op(false);
        ops[0].callData=vm.parseJsonBytes(fixture,".recoveryCallData");ops[0].callGasLimit=200000;
        ops[0].signature=_sig("recoverySignature");
        ep.handleOps(ops,payable(owner));
        assertFalse(MLDSAValidator(fixedModule).ownerRecoveryEnabled(address(account)));
    }
    function testRecoveryDefaultsOnAndCanBeRestoredByAccount() public {
        assertTrue(validator.ownerRecoveryEnabled(address(account)));
        vm.expectEmit(true,false,false,true);
        emit MLDSAValidator.OwnerRecoveryUpdated(address(account),false);
        vm.prank(address(account));validator.setOwnerRecoveryEnabled(false);
        assertFalse(validator.ownerRecoveryEnabled(address(account)));
        vm.expectRevert(MLDSAValidator.OwnerRecoveryDisabled.selector);
        vm.prank(owner);validator.proposeKeyRotation(address(account),keccak256(otherKey));
        vm.expectRevert(MLDSAValidator.OwnerRecoveryDisabled.selector);
        vm.prank(owner);validator.executeKeyRotation(address(account),otherKey);
        vm.expectEmit(true,false,false,true);
        emit MLDSAValidator.OwnerRecoveryUpdated(address(account),true);
        vm.prank(address(account));validator.setOwnerRecoveryEnabled(true);
        vm.prank(owner);validator.proposeKeyRotation(address(account),keccak256(otherKey));
        vm.warp(block.timestamp+24 hours);
        vm.prank(owner);validator.executeKeyRotation(address(account),otherKey);
        assertEq(validator.publicKeyHashes(address(account)),keccak256(otherKey));
    }
    function testDisablingClearsPendingAndDoesNotResetOnRotation() public {
        vm.prank(owner);validator.proposeKeyRotation(address(account),keccak256(otherKey));
        vm.prank(address(account));validator.setOwnerRecoveryEnabled(false);
        (bytes32 hash,uint64 ready)=validator.pendingRotations(address(account));
        assertEq(hash,bytes32(0));assertEq(ready,0);
        vm.prank(address(account));validator.rotateKey(otherKey);
        assertFalse(validator.ownerRecoveryEnabled(address(account)));
        vm.prank(address(account));validator.setOwnerRecoveryEnabled(true);
        vm.warp(block.timestamp+24 hours);
        vm.expectRevert(MLDSAValidator.RotationNotReady.selector);
        vm.prank(owner);validator.executeKeyRotation(address(account),otherKey);
    }
    function testFuzzOnlyActiveAccountCanToggleRecovery(address caller) public {
        vm.assume(caller!=address(account));
        vm.expectRevert(MLDSAValidator.InactiveValidator.selector);
        vm.prank(caller);validator.setOwnerRecoveryEnabled(false);
        assertTrue(validator.ownerRecoveryEnabled(address(account)));
    }
    function testHybridRecoveryCanBeDisabledAndSurvivesReinitialization() public {
        vm.prank(address(account));account.proposeValidatorSwitch(address(hybrid),abi.encode(owner,key));
        vm.warp(block.timestamp+24 hours);
        vm.prank(address(account));account.executeValidatorSwitch(address(hybrid),abi.encode(owner,key));
        assertTrue(hybrid.ownerRecoveryEnabled(address(account)));
        vm.prank(address(account));hybrid.setOwnerRecoveryEnabled(false);
        vm.expectRevert(MLDSAValidator.OwnerRecoveryDisabled.selector);
        vm.prank(owner);hybrid.proposeKeyRotation(address(account),keccak256(otherKey));
        vm.prank(address(account));hybrid.initAccount(address(account),abi.encode(owner,key));
        assertFalse(hybrid.ownerRecoveryEnabled(address(account)));
        vm.expectRevert(MLDSAValidator.InactiveValidator.selector);
        vm.prank(address(account));validator.setOwnerRecoveryEnabled(false);
    }
}
