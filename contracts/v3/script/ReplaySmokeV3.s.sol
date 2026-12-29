// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "forge-std/Script.sol";
import "../src/core/EntryPoint.sol";
import "../src/core/QuantumSafeAccount.sol";

/// @notice Replays only the three pre-authorized smoke UserOps, never a secret key.
contract ReplaySmokeV3 is Script {
    function run() external {
        require(block.chainid == 19480,"QMS Testnet only");
        uint256 key=vm.envOr("DEPLOYER_PRIVATE_KEY",uint256(0));
        if(key==0)key=vm.envOr("PRIVATE_KEY",uint256(0));
        require(key!=0,"Existing deployer signer required");
        uint256 phase=vm.envUint("QS_SMOKE_REPLAY_PHASE");
        require(phase>=1&&phase<=3,"Invalid replay phase");
        string memory json=vm.readFile("smoke-public-operations.json");
        bytes memory payload=vm.parseJsonBytes(json,string.concat(".operations[",vm.toString(phase-1),"].data"));
        require(bytes4(payload)==EntryPoint.handleOps.selector,"Only EntryPoint handleOps allowed");
        bytes memory args=new bytes(payload.length-4);
        for(uint256 i;i<args.length;++i)args[i]=payload[i+4];
        (UserOperation[] memory ops,address payable beneficiary)=abi.decode(args,(UserOperation[],address));
        address account=vm.envAddress("QS_SMOKE_ACCOUNT");
        EntryPoint ep=EntryPoint(payable(vm.envAddress("QS_V3_ENTRYPOINT")));
        require(ops.length==1&&ops[0].sender==account&&beneficiary==vm.addr(key),"Unexpected smoke operation");
        require(ops[0].nonce==phase-1&&ep.getNonce(account,0)==phase-1,"Smoke nonce mismatch");
        require(ops[0].callGasLimit==250000&&ops[0].verificationGasLimit==200000&&
            ops[0].preVerificationGas==50000&&ops[0].maxFeePerGas<=20 gwei,"Smoke gas bounds");
        bytes4 selector=bytes4(ops[0].callData);
        require(selector==(phase==1?QuantumSafeAccount.execute.selector:phase==2?
            QuantumSafeAccount.proposeValidatorSwitch.selector:QuantumSafeAccount.cancelValidatorSwitch.selector),"Unexpected smoke action");
        vm.startBroadcast(key);
        ep.handleOps{gas:1000000}(ops,beneficiary);
        vm.stopBroadcast();
    }
}
