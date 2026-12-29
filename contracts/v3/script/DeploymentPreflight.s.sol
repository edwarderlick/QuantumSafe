// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "forge-std/Script.sol";
import "forge-std/console.sol";
contract DeploymentPreflight is Script {
    function run() external view {
        uint256 key = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        if (key == 0) key = vm.envOr("PRIVATE_KEY", uint256(0));
        require(key != 0, "No deployment signer available in existing environment");
        console.log("PUBLIC_DEPLOYER", vm.addr(key));
    }
}
