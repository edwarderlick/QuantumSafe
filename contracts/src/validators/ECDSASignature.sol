// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/** @notice Shared ECDSA checks. Preserves ECDSAValidator raw/EIP-191 and low-s behavior. */
library ECDSASignature {
    function check(address expectedOwner, bytes32 userOpHash, bytes calldata signature)
        internal pure returns (uint256)
    {
        if (expectedOwner == address(0)) {
            return 1; // No owner configured
        }

        if (signature.length != 65) {
            return 1;
        }

        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 32))
            v := byte(0, calldataload(add(signature.offset, 64)))
        }

        // EIP-2 malleability check
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) {
            return 1;
        }

        if (v < 27) {
            v += 27;
        }
        if (v != 27 && v != 28) {
            return 1;
        }

        // Try raw hash first (standard ERC-4337)
        address signer = ecrecover(userOpHash, v, r, s);
        if (signer == expectedOwner) {
            return 0; // Success
        }

        // Try EIP-191 prefixed hash (common for web3 personal_sign)
        bytes32 ethSignedHash = keccak256(
            abi.encodePacked("\x19Ethereum Signed Message:\n32", userOpHash)
        );
        signer = ecrecover(ethSignedHash, v, r, s);
        if (signer == expectedOwner) {
            return 0; // Success
        }

        return 1; // Validation failed
    }
}
