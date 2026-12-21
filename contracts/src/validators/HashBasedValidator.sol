// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../interfaces/IValidator.sol";

/**
 * @title HashBasedValidator
 * @notice Post-quantum hash-based signature validator for QuantumSafe smart accounts.
 *
 * Implements Winternitz One-Time Signatures arranged in a 16-leaf Merkle Tree
 * (depth 4) over keccak256 hash chains.
 *
 * Hash-based cryptography relies solely on the collision and preimage resistance of
 * cryptographic hash functions (keccak256 / SHA-3), which is mathematically secure
 * against Shor's quantum algorithm.
 *
 * Security Model & One-Time Enforcement:
 * 1. An account registers a 32-byte Merkle Root representing a batch of 16 Winternitz OTS keys.
 * 2. Each UserOperation signature consumes exactly one leaf index (0..15).
 * 3. On-chain state (usedLeaves) tracks key consumption. Any attempt to reuse a consumed
 *    key is rejected on-chain, preventing Winternitz key-leakage attacks.
 * 4. Caller verification: `validateSignature` strictly enforces `msg.sender == account`,
 *    preventing front-running leaf-burning griefing attacks.
 * 5. Secure atomic rotation: If `nextKeyCommitment` is attached, it is cryptographically
 *    bound into the signed digest `keccak256(abi.encode(userOpHash, nextCommitment))`
 *    to prevent mempool tampering/hijacking.
 * 6. Reseeding/rotating to a new key batch increments the account epoch and resets the counter to 16.
 * 7. Last-leaf reserve (16-leaf Merkle batches): the last unused leaf of the current epoch
 *    is accepted only when `nextKeyCommitment` is attached. A normal transfer cannot spend it,
 *    so rotation always remains possible. Switching the account to ECDSA is a UserOp without
 *    `nextKeyCommitment`, so it must happen while 2 or more leaves remain. If only one leaf
 *    is left, rotate first (that last leaf installs the next batch), then switch.
 */
contract HashBasedValidator is IValidator {
    uint256 public constant DIGIT_COUNT = 67; // 64 message nibbles + 3 checksum nibbles
    uint256 public constant W = 16;           // Base 16 (4 bits per digit)
    uint256 public constant MAX_KEYS = 16;     // 16 signatures per tree batch (depth 4)

    // Account => registered post-quantum Merkle root (or single key commitment)
    mapping(address => bytes32) public pqPublicKeys;

    // Account => active key batch epoch (increments on rotation/reseed)
    mapping(address => uint256) public currentEpoch;

    // Account => epoch => leafIndex => consumed status (strictly prevents OTS key reuse)
    mapping(address => mapping(uint256 => mapping(uint256 => bool))) public usedLeaves;

    // Account => total number of consumed signatures across all epochs
    mapping(address => uint256) public totalConsumed;

    // Account => merkle roots that were ever installed (init, rotate, or atomic nextKey)
    mapping(address => mapping(bytes32 => bool)) public usedRoots;

    // Account => independent offline recovery Merkle root (v2)
    mapping(address => bytes32) public recoveryRoots;

    // Account => recovery key epoch (increments whenever setRecoveryRoot is called)
    mapping(address => uint256) public recoveryEpochs;

    // Account => recoveryEpoch => leafIndex => consumed status
    mapping(address => mapping(uint256 => mapping(uint256 => bool))) public usedRecoveryLeaves;

    event PQKeyRegistered(address indexed account, bytes32 indexed pkCommitment);
    event PQKeyRotated(address indexed account, bytes32 indexed oldKey, bytes32 indexed newKey);
    event RecoveryRootSet(address indexed account, bytes32 indexed recoveryRoot, uint256 recoveryEpoch);
    event AccountRecovered(
        address indexed account,
        bytes32 indexed oldRoot,
        bytes32 indexed newRoot,
        uint256 leafIndex,
        uint256 newEpoch
    );
    event OTSKeyConsumed(
        address indexed account,
        uint256 indexed epoch,
        uint256 indexed leafIndex,
        uint256 remainingInEpoch
    );

    /**
     * @notice Initialize the post-quantum public key for an account.
     * @dev Only callable by the smart account itself.
     * @param account The smart account address.
     * @param initData ABI-encoded bytes32 public key commitment (Merkle root).
     */
    function initAccount(address account, bytes calldata initData) public virtual override {
        require(msg.sender == account, "HashBasedValidator: caller must be account");
        bytes32 pkCommitment = abi.decode(initData, (bytes32));
        require(pkCommitment != bytes32(0), "HashBasedValidator: invalid commitment");
        bytes32 oldKey = pqPublicKeys[account];
        require(pkCommitment != oldKey, "HashBasedValidator: reuse old root");
        require(!usedRoots[account][pkCommitment], "HashBasedValidator: root already used");
        usedRoots[account][pkCommitment] = true;
        pqPublicKeys[account] = pkCommitment;
        // Keep usedLeaves of prior epochs. A new epoch starts with 16 unused keys.
        uint256 epoch = currentEpoch[account];
        currentEpoch[account] = epoch == 0 ? 1 : epoch + 1;
        emit PQKeyRegistered(account, pkCommitment);
    }

    /**
     * @notice Rotates the active post-quantum key to a new Merkle root batch.
     * @param newKeyCommitment The new 32-byte Merkle root commitment.
     */
    function rotateKey(bytes32 newKeyCommitment) external {
        require(newKeyCommitment != bytes32(0), "HashBasedValidator: zero key");
        bytes32 oldKey = pqPublicKeys[msg.sender];
        // After an atomic nextKeyCommitment rotation, execute(rotateKey) is a no-op
        // so the epoch is not incremented twice.
        if (oldKey == newKeyCommitment) {
            return;
        }
        require(!usedRoots[msg.sender][newKeyCommitment], "HashBasedValidator: root already used");
        usedRoots[msg.sender][newKeyCommitment] = true;
        pqPublicKeys[msg.sender] = newKeyCommitment;
        currentEpoch[msg.sender]++;
        emit PQKeyRotated(msg.sender, oldKey, newKeyCommitment);
    }

    /**
     * @notice Registers or replaces the independent offline recovery Merkle root for msg.sender.
     * @dev Callable only by the smart account itself (via execute).
     */
    function setRecoveryRoot(bytes32 _recoveryRoot) external {
        require(_recoveryRoot != bytes32(0), "HashBasedValidator: invalid recovery root");
        require(_recoveryRoot != pqPublicKeys[msg.sender], "HashBasedValidator: recovery root matches active root");
        require(_recoveryRoot != recoveryRoots[msg.sender], "HashBasedValidator: recovery root unchanged");
        uint256 nextRecoveryEpoch = ++recoveryEpochs[msg.sender];
        recoveryRoots[msg.sender] = _recoveryRoot;
        emit RecoveryRootSet(msg.sender, _recoveryRoot, nextRecoveryEpoch);
    }

    /**
     * @notice Rotates an account's daily PQ Merkle root using an offline recovery leaf signature.
     * @param account The smart account address to recover.
     * @param newMerkleRoot The new daily 16-leaf Winternitz OTS Merkle root.
     * @param recoverySignature Standard 2304-byte Merkle WOTS signature (leafIndex + 67 preimages + 4 siblings).
     */
    function recoverMerkleRoot(
        address account,
        bytes32 newMerkleRoot,
        bytes calldata recoverySignature
    ) external {
        bytes32 recRoot = recoveryRoots[account];
        require(recRoot != bytes32(0), "HashBasedValidator: no recovery root");
        require(newMerkleRoot != bytes32(0), "HashBasedValidator: zero new root");
        bytes32 oldRoot = pqPublicKeys[account];
        require(newMerkleRoot != oldRoot, "HashBasedValidator: reuse old root");
        require(!usedRoots[account][newMerkleRoot], "HashBasedValidator: root already used");
        require(newMerkleRoot != recRoot, "HashBasedValidator: new root matches recovery root");
        require(recoverySignature.length == 2304, "HashBasedValidator: invalid recovery signature length");

        uint256 leafIndex = abi.decode(recoverySignature[0:32], (uint256));
        require(leafIndex < MAX_KEYS, "HashBasedValidator: invalid recovery leaf");
        uint256 recEpoch = recoveryEpochs[account];
        require(!usedRecoveryLeaves[account][recEpoch][leafIndex], "HashBasedValidator: recovery leaf already used");

        uint256 curEpoch = currentEpoch[account];
        bytes32 recoveryDigest = keccak256(
            abi.encode(
                "QUANTUMSAFE_RECOVERY_V2",
                block.chainid,
                address(this),
                account,
                recEpoch,
                curEpoch,
                newMerkleRoot
            )
        );

        bytes32 otsLeaf = _recoverOtsLeaf(recoverySignature[32:2176], recoveryDigest);
        bytes32 calculatedRoot = _calculateMerkleRoot(recoverySignature[2176:2304], otsLeaf, leafIndex);
        require(calculatedRoot == recRoot, "HashBasedValidator: invalid recovery signature");

        usedRecoveryLeaves[account][recEpoch][leafIndex] = true;
        usedRoots[account][newMerkleRoot] = true;
        uint256 newEpoch = curEpoch + 1;
        currentEpoch[account] = newEpoch;
        pqPublicKeys[account] = newMerkleRoot;

        emit AccountRecovered(account, oldRoot, newMerkleRoot, leafIndex, newEpoch);
    }

    /**
     * @notice Returns the offline recovery root, epoch, and used recovery leaf count for an account.
     */
    function getRecoveryState(
        address account
    ) external view returns (bytes32 recoveryRoot, uint256 recoveryEpoch, uint256 usedCount) {
        recoveryRoot = recoveryRoots[account];
        recoveryEpoch = recoveryEpochs[account];
        if (recoveryRoot != bytes32(0)) {
            for (uint256 i = 0; i < MAX_KEYS; i++) {
                if (usedRecoveryLeaves[account][recoveryEpoch][i]) {
                    usedCount++;
                }
            }
        }
    }

    /**
     * @notice Validates a Winternitz OTS signature and records on-chain consumption.
     * @dev Strictly enforces `msg.sender == account` to prevent front-running signature griefing.
     */
    function validateSignature(
        address account,
        bytes32 userOpHash,
        bytes calldata signature
    ) public virtual override returns (uint256 validationData) {
        require(msg.sender == account, "HashBasedValidator: caller must be account");

        bytes32 expectedPk = pqPublicKeys[account];
        if (expectedPk == bytes32(0)) {
            return 1;
        }

        if (signature.length == 2144) {
            uint256 epoch = currentEpoch[account];
            if (_previewSingleMode(account, expectedPk, epoch, userOpHash, signature) != 0) {
                return 1;
            }
            usedLeaves[account][epoch][0] = true;
            totalConsumed[account]++;
            emit OTSKeyConsumed(account, epoch, 0, 0);
            return 0;
        }

        if (signature.length >= 2304) {
            (uint256 vd, uint256 leafIndex, bytes32 nextCommitment, uint256 epoch) =
                _previewMerkleMode(account, expectedPk, userOpHash, signature);
            if (vd != 0) {
                return vd;
            }
            usedLeaves[account][epoch][leafIndex] = true;
            totalConsumed[account]++;
            emit OTSKeyConsumed(account, epoch, leafIndex, _getRemaining(account, epoch));
            if (nextCommitment != bytes32(0)) {
                pqPublicKeys[account] = nextCommitment;
                currentEpoch[account] = epoch + 1;
                usedRoots[account][nextCommitment] = true;
                emit PQKeyRotated(account, expectedPk, nextCommitment);
            }
            return 0;
        }

        return 1;
    }

    /**
     * @notice Read-only Winternitz OTS check. Does not mark a leaf used (EIP-1271 / staticcall).
     */
    function checkSignature(
        address account,
        bytes32 userOpHash,
        bytes calldata signature
    ) public view virtual override returns (uint256 validationData) {
        bytes32 expectedPk = pqPublicKeys[account];
        if (expectedPk == bytes32(0)) {
            return 1;
        }
        if (signature.length == 2144) {
            return _previewSingleMode(account, expectedPk, currentEpoch[account], userOpHash, signature);
        }
        if (signature.length >= 2304) {
            (uint256 vd, , , ) = _previewMerkleMode(account, expectedPk, userOpHash, signature);
            return vd;
        }
        return 1;
    }

    function _previewSingleMode(
        address account,
        bytes32 expectedPk,
        uint256 epoch,
        bytes32 userOpHash,
        bytes calldata signature
    ) internal view returns (uint256) {
        if (usedLeaves[account][epoch][0]) {
            return 1;
        }
        bytes32 otsLeaf = _recoverOtsLeaf(signature, userOpHash);
        if (otsLeaf != expectedPk) {
            return 1;
        }
        return 0;
    }

    function _previewMerkleMode(
        address account,
        bytes32 expectedPk,
        bytes32 userOpHash,
        bytes calldata signature
    ) internal view returns (uint256 vd, uint256 leafIndex, bytes32 nextCommitment, uint256 epoch) {
        leafIndex = abi.decode(signature[0:32], (uint256));
        if (leafIndex >= MAX_KEYS) {
            return (1, leafIndex, bytes32(0), 0);
        }

        epoch = currentEpoch[account];
        if (usedLeaves[account][epoch][leafIndex]) {
            return (1, leafIndex, bytes32(0), epoch);
        }

        bytes32 messageToVerify = userOpHash;
        nextCommitment = bytes32(0);

        if (signature.length >= 2336) {
            nextCommitment = bytes32(signature[2304:2336]);
            if (nextCommitment != bytes32(0)) {
                if (nextCommitment == expectedPk) {
                    return (1, leafIndex, bytes32(0), epoch);
                }
                if (usedRoots[account][nextCommitment]) {
                    return (1, leafIndex, bytes32(0), epoch);
                }
                messageToVerify = keccak256(abi.encode(userOpHash, nextCommitment));
            }
        }

        if (_getRemaining(account, epoch) == 1 && nextCommitment == bytes32(0)) {
            return (1, leafIndex, bytes32(0), epoch);
        }

        bytes32 otsLeaf = _recoverOtsLeaf(signature[32:2176], messageToVerify);
        bytes32 calculatedRoot = _calculateMerkleRoot(signature[2176:2304], otsLeaf, leafIndex);
        if (calculatedRoot != expectedPk) {
            return (1, leafIndex, bytes32(0), epoch);
        }
        return (0, leafIndex, nextCommitment, epoch);
    }

    function _calculateMerkleRoot(
        bytes calldata proofData,
        bytes32 leaf,
        uint256 leafIndex
    ) internal pure returns (bytes32 calculatedRoot) {
        calculatedRoot = leaf;
        for (uint256 i = 0; i < 4; i++) {
            bytes32 sibling = bytes32(proofData[i * 32 : (i + 1) * 32]);
            if ((leafIndex >> i) & 1 == 1) {
                calculatedRoot = keccak256(abi.encodePacked(sibling, calculatedRoot));
            } else {
                calculatedRoot = keccak256(abi.encodePacked(calculatedRoot, sibling));
            }
        }
    }

    /**
     * @notice Reconstructs the Winternitz OTS public key leaf from revealed preimages and message hash.
     */
    function _recoverOtsLeaf(
        bytes calldata sigData,
        bytes32 messageHash
    ) internal pure returns (bytes32) {
        uint8[67] memory digits = computeDigits(messageHash);
        bytes32[67] memory recoveredPkLeaves;

        for (uint256 i = 0; i < DIGIT_COUNT; i++) {
            bytes32 cur = bytes32(sigData[i * 32 : (i + 1) * 32]);
            uint8 steps = 15 - digits[i];
            for (uint8 s = 0; s < steps; s++) {
                cur = keccak256(abi.encodePacked(cur, uint8(i)));
            }
            recoveredPkLeaves[i] = cur;
        }

        return keccak256(abi.encode(recoveredPkLeaves));
    }

    /**
     * @notice Returns remaining unused signatures for an account in the active epoch.
     */
    function getRemainingSignatures(address account) external view returns (uint256) {
        if (pqPublicKeys[account] == bytes32(0)) return 0;
        return _getRemaining(account, currentEpoch[account]);
    }

    /**
     * @notice Checks if a specific leaf index in the current epoch has been consumed.
     */
    function isLeafUsed(address account, uint256 leafIndex) external view returns (bool) {
        return usedLeaves[account][currentEpoch[account]][leafIndex];
    }

    function _getRemaining(address account, uint256 epoch) internal view returns (uint256) {
        uint256 used = 0;
        for (uint256 i = 0; i < MAX_KEYS; i++) {
            if (usedLeaves[account][epoch][i]) {
                used++;
            }
        }
        return MAX_KEYS - used;
    }

    /**
     * @notice Expands a 32-byte message hash into 64 nibbles + 3 checksum nibbles.
     */
    function computeDigits(bytes32 messageHash) public pure returns (uint8[67] memory digits) {
        uint256 checksum = 0;

        for (uint256 i = 0; i < 32; i++) {
            uint8 b = uint8(messageHash[i]);
            uint8 high = b >> 4;
            uint8 low = b & 0x0f;

            digits[i * 2] = high;
            digits[i * 2 + 1] = low;

            checksum += (15 - high);
            checksum += (15 - low);
        }

        digits[64] = uint8((checksum >> 8) & 0x0f);
        digits[65] = uint8((checksum >> 4) & 0x0f);
        digits[66] = uint8(checksum & 0x0f);
    }

    /**
     * @notice Helper to compute the WOTS public key leaf commitment from raw base seeds.
     */
    function computePublicKeyRoot(bytes32[67] calldata seeds) external pure returns (bytes32) {
        bytes32[67] memory pkLeaves;
        for (uint256 i = 0; i < DIGIT_COUNT; i++) {
            bytes32 cur = seeds[i];
            for (uint8 s = 0; s < 15; s++) {
                cur = keccak256(abi.encodePacked(cur, uint8(i)));
            }
            pkLeaves[i] = cur;
        }
        return keccak256(abi.encode(pkLeaves));
    }

    /**
     * @notice Helper to compute a depth-4 Merkle Root over 16 Winternitz OTS public key leaves.
     */
    function computeMerkleRoot(bytes32[16] calldata leaves) external pure returns (bytes32) {
        bytes32[8] memory l1;
        for (uint256 i = 0; i < 8; i++) {
            l1[i] = keccak256(abi.encodePacked(leaves[i * 2], leaves[i * 2 + 1]));
        }
        bytes32[4] memory l2;
        for (uint256 i = 0; i < 4; i++) {
            l2[i] = keccak256(abi.encodePacked(l1[i * 2], l1[i * 2 + 1]));
        }
        bytes32[2] memory l3;
        for (uint256 i = 0; i < 2; i++) {
            l3[i] = keccak256(abi.encodePacked(l2[i * 2], l2[i * 2 + 1]));
        }
        return keccak256(abi.encodePacked(l3[0], l3[1]));
    }

    /**
     * @notice Generates the 4 Merkle proof siblings for leafIndex out of 16 leaves.
     */
    function getMerkleProof(
        bytes32[16] calldata leaves,
        uint256 leafIndex
    ) external pure returns (bytes32[4] memory proof) {
        require(leafIndex < 16, "Index out of range");

        bytes32[8] memory l1;
        for (uint256 i = 0; i < 8; i++) {
            l1[i] = keccak256(abi.encodePacked(leaves[i * 2], leaves[i * 2 + 1]));
        }
        bytes32[4] memory l2;
        for (uint256 i = 0; i < 4; i++) {
            l2[i] = keccak256(abi.encodePacked(l1[i * 2], l1[i * 2 + 1]));
        }
        bytes32[2] memory l3;
        for (uint256 i = 0; i < 2; i++) {
            l3[i] = keccak256(abi.encodePacked(l2[i * 2], l2[i * 2 + 1]));
        }

        proof[0] = leaves[leafIndex ^ 1];
        proof[1] = l1[(leafIndex >> 1) ^ 1];
        proof[2] = l2[(leafIndex >> 2) ^ 1];
        proof[3] = l3[(leafIndex >> 3) ^ 1];
    }
}
