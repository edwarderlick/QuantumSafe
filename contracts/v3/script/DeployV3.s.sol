// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "forge-std/Script.sol";
import "forge-std/console.sol";
import "../src/core/EntryPoint.sol";
import "../src/factory/QuantumSafeAccountFactory.sol";
import "../src/validators/ECDSAValidator.sol";
import "../src/validators/HybridValidator.sol";
import "../src/paymasters/BasicPaymaster.sol";

/// @notice QMS Testnet only. Stage 0 simulates the complete plan; stages 1..7 are sequential broadcasts.
contract DeployV3 is Script {
    uint256 constant QMS_CHAIN = 19480;
    uint256 constant PAYMASTER_FUNDING = 0.02 ether;
    function run() external {
        require(block.chainid == QMS_CHAIN, "Deployment restricted to QMS Testnet 19480");
        uint256 key = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        if (key == 0) key = vm.envOr("PRIVATE_KEY", uint256(0));
        require(key != 0, "Existing deployer signer required");
        address deployer = vm.addr(key);
        uint256 stage = vm.envOr("QS_V3_STAGE", uint256(0));
        require(stage <= 7, "Invalid deployment stage");
        console.log("PUBLIC_DEPLOYER", deployer);
        EntryPoint ep;
        QuantumSafeAccountFactory factory;
        vm.startBroadcast(key);
        if(stage == 0 || stage == 1) {
            ep = new EntryPoint();
            require(address(ep.senderCreator()).code.length > 0, "SenderCreator has no code");
            require(ep.senderCreator().entryPoint() == address(ep), "SenderCreator wiring mismatch");
            console.log("PUBLIC_ENTRYPOINT", address(ep));
            console.log("PUBLIC_SENDERCREATOR", address(ep.senderCreator()));
        } else ep = EntryPoint(payable(vm.envAddress("QS_V3_ENTRYPOINT")));
        if(stage == 0 || stage == 2) {
            ECDSAValidator ec = new ECDSAValidator();
            require(ec.supportsMessageSignatures(), "ECDSA capability mismatch");
            console.log("PUBLIC_ECDSA", address(ec));
        }
        if(stage == 0 || stage == 3) {
            HashBasedValidator pq = new HashBasedValidator();
            require(pq.MERKLE_DEPTH() == 6 && pq.MAX_KEYS() == 64, "PQ depth mismatch");
            console.log("PUBLIC_PQ", address(pq));
        }
        if(stage == 0 || stage == 4) {
            HybridValidator hybrid = new HybridValidator();
            require(hybrid.MERKLE_DEPTH() == 6 && hybrid.MAX_KEYS() == 64, "Hybrid depth mismatch");
            console.log("PUBLIC_HYBRID", address(hybrid));
        }
        if(stage == 0 || stage == 5) {
            factory = new QuantumSafeAccountFactory(ep);
            require(address(factory.entryPoint()) == address(ep), "Factory EntryPoint mismatch");
            console.log("PUBLIC_FACTORY", address(factory));
        } else if(stage >= 6) factory = QuantumSafeAccountFactory(vm.envAddress("QS_V3_FACTORY"));
        if(stage == 0 || stage == 6) {
            BasicPaymaster pm = new BasicPaymaster(ep, deployer, factory);
            require(address(pm.entryPoint()) == address(ep) && address(pm.factory()) == address(factory), "Paymaster wiring mismatch");
            require(pm.owner() == deployer && !pm.sponsorAll() && !pm.sponsorFactoryAccounts(), "Paymaster policy mismatch");
            console.log("PUBLIC_PAYMASTER", address(pm));
            if(stage == 0) pm.deposit{value:PAYMASTER_FUNDING}();
        }
        if(stage == 7) {
            BasicPaymaster pm = BasicPaymaster(payable(vm.envAddress("QS_V3_PAYMASTER")));
            require(address(pm.entryPoint()) == address(ep) && pm.getDeposit() == 0, "Unexpected paymaster funding state");
            pm.deposit{value:PAYMASTER_FUNDING}();
            console.log("PUBLIC_PAYMASTER_FUNDED", address(pm));
        }
        vm.stopBroadcast();
    }
}
