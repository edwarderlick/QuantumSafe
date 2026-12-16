// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "forge-std/console.sol";

/**
 * @title WithdrawOldPaymaster
 * @notice Pulls the remaining deposit out of the OLD (still drainable) paymaster.
 *
 * Dry run (prints deposit, sends nothing):
 *   forge script script/WithdrawOldPaymaster.s.sol:WithdrawOldPaymaster --rpc-url https://rpc.testnet.qms.finance
 *
 * Live withdraw (you run this, not the agent):
 *   forge script script/WithdrawOldPaymaster.s.sol:WithdrawOldPaymaster --rpc-url https://rpc.testnet.qms.finance --broadcast
 *   forge script script/WithdrawOldPaymaster.s.sol:WithdrawOldPaymaster --rpc-url https://sepolia.base.org --broadcast
 *   forge script script/WithdrawOldPaymaster.s.sol:WithdrawOldPaymaster --rpc-url https://sepolia-rollup.arbitrum.io/rpc --broadcast
 *
 * Loads PRIVATE_KEY or DEPLOYER_PRIVATE_KEY from contracts/.env. Never logs the key.
 *
 * Old addresses are hardcoded to match src/contracts/addresses.js and the
 * current deployed_addresses*.json (same six CREATE2 addresses on all 3 chains).
 * This script does not read those JSON files for the withdraw target, so a later
 * deploy cannot accidentally point this at the new paymaster.
 */
interface IOldPaymaster {
    function owner() external view returns (address);
    function entryPoint() external view returns (address);
    function getDeposit() external view returns (uint256);
    function withdrawTo(address payable target, uint256 amount) external;
}

interface IOldEntryPoint {
    function balanceOf(address account) external view returns (uint256);
}

contract WithdrawOldPaymaster is Script {
    address constant OLD_ENTRY_POINT = 0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152;
    address constant OLD_PAYMASTER = 0xE97408a04D91cc9502D79577b6113c384f9AE606;

    function run() external {
        uint256 pk = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        if (pk == 0) {
            pk = vm.envUint("PRIVATE_KEY");
        }
        address wallet = vm.addr(pk);

        IOldPaymaster paymaster = IOldPaymaster(OLD_PAYMASTER);
        IOldEntryPoint entryPoint = IOldEntryPoint(OLD_ENTRY_POINT);

        address onChainOwner = paymaster.owner();
        address onChainEp = paymaster.entryPoint();
        uint256 viaPaymaster = paymaster.getDeposit();
        uint256 viaEntryPoint = entryPoint.balanceOf(OLD_PAYMASTER);

        console.log("Chain ID              :", block.chainid);
        console.log("Signer (owner wallet) :", wallet);
        console.log("Old EntryPoint        :", OLD_ENTRY_POINT);
        console.log("Old BasicPaymaster    :", OLD_PAYMASTER);
        console.log("Paymaster.owner()     :", onChainOwner);
        console.log("Paymaster.entryPoint():", onChainEp);
        console.log("getDeposit() wei      :", viaPaymaster);
        console.log("balanceOf(pm) wei     :", viaEntryPoint);

        require(onChainEp == OLD_ENTRY_POINT, "WithdrawOldPaymaster: paymaster is not the old EntryPoint");
        require(onChainOwner == wallet, "WithdrawOldPaymaster: PRIVATE_KEY is not the paymaster owner");
        require(viaPaymaster == viaEntryPoint, "WithdrawOldPaymaster: getDeposit != EntryPoint.balanceOf");

        if (viaEntryPoint == 0) {
            console.log("Deposit is already 0. Nothing to withdraw.");
            return;
        }

        vm.startBroadcast(pk);
        paymaster.withdrawTo(payable(wallet), viaEntryPoint);
        vm.stopBroadcast();

        uint256 left = entryPoint.balanceOf(OLD_PAYMASTER);
        console.log("Deposit after withdraw:", left);
        console.log("Withdrawn to          :", wallet);
        require(left == 0, "WithdrawOldPaymaster: deposit still non-zero");
    }
}
