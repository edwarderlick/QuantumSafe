// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import "forge-std/Test.sol";
import "../src/vendor/fireblocks/MLDSA44Verifier.sol";
contract VerifierPublicKeyData { constructor(bytes memory key) { bytes memory code=abi.encodePacked(hex"00",key); assembly ("memory-safe") { return(add(code,32),mload(code)) } } }

// Separate compilation unit: the verifier's optimizer settings must not change
// QuantumSafeAccount/Factory bytecode or their CREATE2 addresses.
contract MLDSAVerifierBuildTest is Test {
    function testOptimizedShanghaiVerifier() public {
        address helper=address(0x4444);
        vm.etch(helper,vm.parseBytes(string.concat("0x",vm.readFile("src/vendor/fireblocks/f1600_170.hex"))));
        MLDSA44Verifier verifier=new MLDSA44Verifier(helper);
        string memory fixture=vm.readFile("test/fixtures/mldsa/noble.json");
        address pointer=address(new VerifierPublicKeyData(vm.parseJsonBytes(fixture,".key.expandedKey")));
        bytes memory sig=vm.parseJsonBytes(fixture,".key.rawSignature");
        bytes32 digest=vm.parseJsonBytes32(fixture,".hash");
        uint256 beforeGas=gasleft();
        bool valid=verifier.verify(pointer,abi.encodePacked(digest),sig);
        uint256 used=beforeGas-gasleft();
        assertTrue(valid);
        emit log_named_uint("Optimized Shanghai verification gas",used);
        emit log_named_uint("Verifier runtime bytes",address(verifier).code.length);
        assertLe(address(verifier).code.length,24576);
    }
}
