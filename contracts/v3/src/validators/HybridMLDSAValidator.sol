// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MLDSAValidator} from "./MLDSAValidator.sol";
import {ECDSASignature} from "./ECDSASignature.sol";

/// @notice Both factors authorize the identical account-domain-separated digest.
/// @dev Wire signature: ECDSA r||s||v (65 bytes) || ML-DSA-44 (2420 bytes).
contract HybridMLDSAValidator is MLDSAValidator {
    constructor(address verifier_) MLDSAValidator(verifier_) {}

    function _check(address account, bytes32 digest, bytes calldata signature)
        internal view override returns (uint256)
    {
        if (signature.length != 65 + SIGNATURE_BYTES) return 1;
        if (ECDSASignature.check(owners[account], digest, signature[:65]) != 0) return 1;
        return super._check(account, digest, signature[65:]);
    }
}
