// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "forge-std/Script.sol";
import "forge-std/console.sol";
import "../src/core/EntryPoint.sol";
import "../src/factory/QuantumSafeAccountFactory.sol";
import "../src/validators/ECDSAValidator.sol";

contract SmokeV3 is Script {
    function run() external {
        require(block.chainid == 19480, "Smoke test restricted to QMS Testnet");
        uint256 deployerKey = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        if (deployerKey == 0) deployerKey = vm.envOr("PRIVATE_KEY", uint256(0));
        require(deployerKey != 0, "Existing deployer signer required");
        uint256 ownerKey = vm.envUint("QS_SMOKE_PRIVATE_KEY");
        address owner = vm.addr(ownerKey);
        require(owner != vm.addr(deployerKey), "Smoke owner must be throwaway");
        uint256 phase = vm.envOr("QS_SMOKE_PHASE", uint256(0));
        require(phase <= 5, "Invalid smoke phase");
        EntryPoint ep = EntryPoint(payable(vm.envAddress("QS_V3_ENTRYPOINT")));
        QuantumSafeAccountFactory factory = QuantumSafeAccountFactory(vm.envAddress("QS_V3_FACTORY"));
        address ec = vm.envAddress("QS_V3_ECDSA");
        address pq = vm.envAddress("QS_V3_PQ");
        uint256 salt = vm.envUint("QS_SMOKE_SALT");
        uint256 fee = vm.envUint("QS_SMOKE_GAS_PRICE");
        require(fee > 0 && fee <= 10 gwei, "Smoke gas price exceeds safety cap");
        QuantumSafeAccount account = QuantumSafeAccount(payable(factory.getAddress(ec, abi.encode(owner), salt)));
        console.log("PUBLIC_SMOKE_OWNER", owner);
        console.log("PUBLIC_SMOKE_ACCOUNT", address(account));
        vm.startBroadcast(deployerKey);
        if (phase == 0 || phase == 1) {
            require(address(account).code.length == 0 && vm.getNonce(owner) == 0 && owner.balance == 0, "Smoke identities must be fresh");
            account = factory.createAccount(ec, abi.encode(owner), salt);
        }
        require(address(account).code.length > 0 && address(account.entryPoint()) == address(ep), "Smoke account wiring mismatch");
        require(account.activeValidator() == ec && ECDSAValidator(ec).owners(address(account)) == owner, "Smoke owner/validator mismatch");
        if (phase == 0 || phase == 2) {
            require(address(account).balance == 0, "Smoke account already funded");
            (bool funded,) = payable(address(account)).call{value:0.005 ether}("");
            require(funded, "Smoke funding failed");
        }
        if (phase == 0 || phase == 3) {
            uint256 beforeBalance = owner.balance;
            _submit(ep, account, abi.encodeCall(account.execute,(owner, 0.000001 ether, bytes(""))), ownerKey, fee);
            require(owner.balance == beforeBalance + 0.000001 ether, "Inner transfer did not succeed");
        }
        if (phase == 0 || phase == 4) {
            bytes32 root = keccak256(abi.encode("TIMLOCK SMOKE ONLY, NEVER ACTIVATE", owner, address(account)));
            _submit(ep, account, abi.encodeCall(account.proposeValidatorSwitch,(pq,abi.encode(root))),ownerKey,fee);
            (address next,,uint64 afterTime) = account.pendingValidatorSwitch();
            require(next == pq && uint256(afterTime) == block.timestamp + 24 hours, "Smoke timelock mismatch");
        }
        if (phase == 0 || phase == 5) {
            _submit(ep, account, abi.encodeCall(account.cancelValidatorSwitch,()),ownerKey,fee);
            (address next,,) = account.pendingValidatorSwitch();
            require(next == address(0), "Smoke proposal cleanup failed");
        }
        vm.stopBroadcast();
    }
    function _submit(EntryPoint ep, QuantumSafeAccount account, bytes memory data, uint256 ownerKey, uint256 fee) internal {
        UserOperation memory op;
        op.sender = address(account);
        op.nonce = ep.getNonce(address(account),0);
        op.callData = data;
        op.callGasLimit = 250000;
        op.verificationGasLimit = 200000;
        op.preVerificationGas = 50000;
        op.maxFeePerGas = fee * 2;
        op.maxPriorityFeePerGas = fee;
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerKey,account.userOpSigningHash(ep.getUserOpHash(op)));
        op.signature = abi.encodePacked(r,s,v);
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;
        ep.handleOps(ops,payable(vm.addr(vm.envOr("DEPLOYER_PRIVATE_KEY",vm.envOr("PRIVATE_KEY",uint256(0))))));
    }
}
