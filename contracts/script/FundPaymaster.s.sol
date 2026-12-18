// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "forge-std/console.sol";

/**
 * @title FundPaymaster
 * @notice Deposits native token into the NEW EntryPoint for the NEW BasicPaymaster.
 *
 * Reads addresses from the JSON written by Deploy.s.sol (run deploy first).
 * Amount comes from PAYMASTER_DEPOSIT in .env, e.g. 0.01 (ether units).
 *
 * Dry run:
 *   forge script script/FundPaymaster.s.sol:FundPaymaster --rpc-url https://rpc.testnet.qms.finance
 *
 * Live deposit (you run this):
 *   forge script script/FundPaymaster.s.sol:FundPaymaster --rpc-url https://rpc.testnet.qms.finance --broadcast
 *   forge script script/FundPaymaster.s.sol:FundPaymaster --rpc-url https://sepolia.base.org --broadcast
 *   forge script script/FundPaymaster.s.sol:FundPaymaster --rpc-url https://sepolia-rollup.arbitrum.io/rpc --broadcast
 */
interface INewPaymaster {
    function owner() external view returns (address);
    function entryPoint() external view returns (address);
    function getDeposit() external view returns (uint256);
    function deposit() external payable;
}

interface INewEntryPoint {
    function balanceOf(address account) external view returns (uint256);
}

contract FundPaymaster is Script {
    // First generation (all chains)
    address constant GEN1_ENTRY_POINT = 0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152;
    address constant GEN1_PAYMASTER = 0xE97408a04D91cc9502D79577b6113c384f9AE606;
    // Finding 1 / 4
    address constant QMS_F14_ENTRY_POINT = 0xB284D272fCF50BC9CEDe0dCEA41bB7FD95298608;
    address constant QMS_F14_PAYMASTER = 0x6a0DaD332E9d847D6742550B3fb11903770EeA5e;
    address constant L2_F14_ENTRY_POINT = 0xa2728183e0124772Fd80A2D2a0BC3Fc53eDFe779;
    address constant L2_F14_PAYMASTER = 0xeF75c3e037d29A384b656fcD5558ee61379f2971;
    // Finding 5 / EIP-1271 — refuse until JSON is the security-fix redeploy
    address constant QMS_F5_ENTRY_POINT = 0x27a510a274A7D2ede2A11a6929b60A406d7f326D;
    address constant QMS_F5_PAYMASTER = 0x6960D44539cb600D780D2C08199CE13809F31610;
    address constant L2_F5_ENTRY_POINT = 0x6a0DaD332E9d847D6742550B3fb11903770EeA5e;
    address constant L2_F5_PAYMASTER = 0xFD75F719e7d8C7fC3ACc4a54E6d9F10453Dc89b2;

    function run() external {
        uint256 pk = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        if (pk == 0) {
            pk = vm.envUint("PRIVATE_KEY");
        }
        address wallet = vm.addr(pk);

        uint256 amount = _parseEtherString(vm.envString("PAYMASTER_DEPOSIT"));
        require(amount > 0, "FundPaymaster: set PAYMASTER_DEPOSIT in .env (e.g. 0.01)");

        (address entryPointAddr, address paymasterAddr) = _readNewAddresses();
        require(entryPointAddr != address(0) && paymasterAddr != address(0), "FundPaymaster: missing JSON addresses");
        require(!_isRetiredEntryPoint(entryPointAddr), "FundPaymaster: JSON still has a previous EntryPoint. Deploy first.");
        require(!_isRetiredPaymaster(paymasterAddr), "FundPaymaster: JSON still has a previous paymaster. Deploy first.");

        INewPaymaster paymaster = INewPaymaster(paymasterAddr);
        INewEntryPoint entryPoint = INewEntryPoint(entryPointAddr);

        address onChainEp = paymaster.entryPoint();
        address onChainOwner = paymaster.owner();
        uint256 beforeBal = entryPoint.balanceOf(paymasterAddr);

        console.log("Chain ID           :", block.chainid);
        console.log("Signer             :", wallet);
        console.log("New EntryPoint     :", entryPointAddr);
        console.log("New BasicPaymaster :", paymasterAddr);
        console.log("Paymaster.owner()  :", onChainOwner);
        console.log("Paymaster.entryPoint():", onChainEp);
        console.log("Deposit before wei :", beforeBal);
        console.log("Deposit amount wei :", amount);

        require(onChainEp == entryPointAddr, "FundPaymaster: paymaster.entryPoint() != JSON entryPoint");
        require(wallet.balance >= amount, "FundPaymaster: signer native balance is too low");

        vm.startBroadcast(pk);
        paymaster.deposit{value: amount}();
        vm.stopBroadcast();

        uint256 afterBal = entryPoint.balanceOf(paymasterAddr);
        console.log("Deposit after wei  :", afterBal);
        require(afterBal >= beforeBal + amount, "FundPaymaster: deposit did not increase");
    }

    function _readNewAddresses() internal view returns (address entryPointAddr, address paymasterAddr) {
        string memory path = block.chainid == 84532
            ? "deployed_addresses_base_sepolia.json"
            : block.chainid == 421614
                ? "deployed_addresses_arbitrum_sepolia.json"
                : "deployed_addresses.json";
        string memory json = vm.readFile(path);
        entryPointAddr = vm.parseJsonAddress(json, ".entryPoint");
        paymasterAddr = vm.parseJsonAddress(json, ".basicPaymaster");
        console.log("Read JSON file     :", path);
    }

    function _isRetiredEntryPoint(address ep) internal pure returns (bool) {
        return ep == GEN1_ENTRY_POINT
            || ep == QMS_F14_ENTRY_POINT
            || ep == L2_F14_ENTRY_POINT
            || ep == QMS_F5_ENTRY_POINT
            || ep == L2_F5_ENTRY_POINT;
    }

    function _isRetiredPaymaster(address pm) internal pure returns (bool) {
        return pm == GEN1_PAYMASTER
            || pm == QMS_F14_PAYMASTER
            || pm == L2_F14_PAYMASTER
            || pm == QMS_F5_PAYMASTER
            || pm == L2_F5_PAYMASTER;
    }

    /// @dev Reads ether units from a string like "0.01" or "1". This forge-std has no parseEther.
    function _parseEtherString(string memory s) internal pure returns (uint256) {
        bytes memory b = bytes(s);
        require(b.length > 0, "FundPaymaster: empty PAYMASTER_DEPOSIT");
        uint256 intPart;
        uint256 fracPart;
        uint256 fracDigits;
        bool seenDot;
        for (uint256 i = 0; i < b.length; i++) {
            bytes1 c = b[i];
            if (c == ".") {
                require(!seenDot, "FundPaymaster: bad PAYMASTER_DEPOSIT");
                seenDot = true;
                continue;
            }
            require(c >= "0" && c <= "9", "FundPaymaster: bad PAYMASTER_DEPOSIT");
            uint256 digit = uint8(c) - 48;
            if (!seenDot) {
                intPart = intPart * 10 + digit;
            } else {
                fracPart = fracPart * 10 + digit;
                fracDigits += 1;
            }
        }
        require(fracDigits <= 18, "FundPaymaster: too many decimals");
        return intPart * 1 ether + fracPart * (10 ** (18 - fracDigits));
    }
}
