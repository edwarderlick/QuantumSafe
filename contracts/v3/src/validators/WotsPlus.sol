// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Custom Keccak-256 WOTS+ parameterization, n=32, w=16.
/// @dev RFC 8391 section 3.1.2 key/mask structure, NOT an RFC XMSS parameter set.
/// Public seed MUST be fresh per independent batch. Never submit secret seeds on-chain.
library WotsPlus {
    function chain(bytes32 value, bytes32 publicSeed, uint256 leaf, uint256 digit, uint256 start, uint256 steps)
        internal
        pure
        returns (bytes32)
    {
        require(publicSeed != bytes32(0), "WOTS: zero public seed");
        require(leaf <= type(uint32).max && digit < 67 && start <= 15 && steps <= 15 - start, "WOTS: chain bounds");
        for (uint256 j = start; j < start + steps; ++j) {
            // 32-byte ADRS: layer, tree, type, OTS index, chain, step, key/mask.
            bytes32 key = keccak256(
                abi.encodePacked(
                    uint256(3),
                    publicSeed,
                    uint32(0),
                    uint64(0),
                    uint32(0),
                    uint32(leaf),
                    uint32(digit),
                    uint32(j),
                    uint32(0)
                )
            );
            bytes32 mask = keccak256(
                abi.encodePacked(
                    uint256(3),
                    publicSeed,
                    uint32(0),
                    uint64(0),
                    uint32(0),
                    uint32(leaf),
                    uint32(digit),
                    uint32(j),
                    uint32(1)
                )
            );
            value = keccak256(abi.encodePacked(uint256(0), key, value ^ mask));
        }
        return value;
    }
}
