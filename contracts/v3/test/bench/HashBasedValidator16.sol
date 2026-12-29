// TEST-ONLY depth-4 comparator generated from v3. NEVER deploy this benchmark.
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../../src/interfaces/IValidator.sol";
import "../../src/validators/WotsPlus.sol";

/**
 *  @notice v3 Keccak WOTS+ validator with 64-leaf Merkle batches.
 * Signature: index(32) | publicSeed(32) | OTS(2144) | proof(192) | optional nextRoot(32).
 * The public seed and index are committed in each leaf. No legacy unsalted/single-key format.
 * The final unused leaf is reserved for atomic rotation. Never reuse an OTS secret.
 */
contract HashBasedValidator16 is IValidator {
    uint256 public constant DIGIT_COUNT = 67; // 64 message nibbles + 3 checksum nibbles
    uint256 public constant W = 16; // Base 16 (4 bits per digit)
    uint256 public constant MERKLE_DEPTH = 4;
    uint256 public constant MAX_KEYS = 1 << MERKLE_DEPTH;
    uint256 public constant OTS_END = 64 + 67 * 32;
    uint256 public constant SIGNATURE_BYTES = OTS_END + MERKLE_DEPTH * 32;

    // Account => registered post-quantum Merkle root
    mapping(address => bytes32) public pqPublicKeys;

    // Account => active key batch epoch (increments on rotation/reseed)
    mapping(address => uint256) public currentEpoch;

    // Account => epoch => leafIndex => consumed status (strictly prevents OTS key reuse)
    mapping(address => mapping(uint256 => mapping(uint256 => bool))) public usedLeaves;

    // Account => total number of consumed signatures across all epochs
    mapping(address => uint256) public totalConsumed;
    mapping(address => mapping(uint256 => uint256)) public consumedInEpoch;

    // Account => merkle roots that were ever installed (init, rotate, or atomic nextKey)
    mapping(address => mapping(bytes32 => bool)) public usedRoots;

    // Account => independent offline recovery Merkle root
    mapping(address => bytes32) public recoveryRoots;

    // Account => recovery key epoch (increments whenever setRecoveryRoot is called)
    mapping(address => uint256) public recoveryEpochs;
    mapping(address => mapping(bytes32 => bool)) public usedRecoveryRoots;
    event RecoveryRootCleared(address indexed account, bytes32 indexed oldRoot, uint256 recoveryEpoch);

    // Account => recoveryEpoch => leafIndex => consumed status
    mapping(address => mapping(uint256 => mapping(uint256 => bool))) public usedRecoveryLeaves;

    event PQKeyRegistered(address indexed account, bytes32 indexed pkCommitment);
    event PQKeyRotated(address indexed account, bytes32 indexed oldKey, bytes32 indexed newKey);
    event RecoveryRootSet(address indexed account, bytes32 indexed recoveryRoot, uint256 recoveryEpoch);
    event AccountRecovered(
        address indexed account, bytes32 indexed oldRoot, bytes32 indexed newRoot, uint256 leafIndex, uint256 newEpoch
    );
    event OTSKeyConsumed(
        address indexed account, uint256 indexed epoch, uint256 indexed leafIndex, uint256 remainingInEpoch
    );

    /**
     * @notice Initialize the post-quantum public key for an account.
     * @dev Only callable by the smart account itself.
     * @param account The smart account address.
     * @param initData ABI-encoded bytes32 public key commitment (Merkle root).
     */
    function initAccount(address account, bytes calldata initData) public virtual override {
        require(msg.sender == account && account.code.length > 0, "HashBasedValidator: caller must be account");
        require(initData.length == 32, "HashBasedValidator: invalid init length");
        bytes32 pkCommitment = abi.decode(initData, (bytes32));
        require(pkCommitment != bytes32(0), "HashBasedValidator: invalid commitment");
        bytes32 oldKey = pqPublicKeys[account];
        require(pkCommitment != oldKey, "HashBasedValidator: reuse old root");
        require(
            !usedRoots[account][pkCommitment] && !usedRecoveryRoots[account][pkCommitment],
            "HashBasedValidator: root already used"
        );
        usedRoots[account][pkCommitment] = true;
        pqPublicKeys[account] = pkCommitment;
        // Preserve consumption history. A new epoch starts with MAX_KEYS unused keys.
        uint256 epoch = currentEpoch[account];
        currentEpoch[account] = epoch == 0 ? 1 : epoch + 1;
        emit PQKeyRegistered(account, pkCommitment);
    }

    /**
     * @notice Rotates the active post-quantum key to a new Merkle root batch.
     * @param newKeyCommitment The new 32-byte Merkle root commitment.
     */
    function rotateKey(bytes32 newKeyCommitment) external {
        require(pqPublicKeys[msg.sender] != bytes32(0), "HashBasedValidator: not initialized");
        require(newKeyCommitment != bytes32(0), "HashBasedValidator: zero key");
        bytes32 oldKey = pqPublicKeys[msg.sender];
        // After an atomic nextKeyCommitment rotation, execute(rotateKey) is a no-op
        // so the epoch is not incremented twice.
        if (oldKey == newKeyCommitment) {
            return;
        }
        require(
            !usedRoots[msg.sender][newKeyCommitment] && !usedRecoveryRoots[msg.sender][newKeyCommitment],
            "HashBasedValidator: root already used"
        );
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
        require(pqPublicKeys[msg.sender] != bytes32(0), "HashBasedValidator: not initialized");
        require(_recoveryRoot != bytes32(0), "HashBasedValidator: invalid recovery root");
        require(_recoveryRoot != pqPublicKeys[msg.sender], "HashBasedValidator: recovery root matches active root");
        require(_recoveryRoot != recoveryRoots[msg.sender], "HashBasedValidator: recovery root unchanged");
        require(
            !usedRecoveryRoots[msg.sender][_recoveryRoot] && !usedRoots[msg.sender][_recoveryRoot],
            "HashBasedValidator: recovery root already used"
        );
        usedRecoveryRoots[msg.sender][_recoveryRoot] = true;
        uint256 nextRecoveryEpoch = ++recoveryEpochs[msg.sender];
        recoveryRoots[msg.sender] = _recoveryRoot;
        emit RecoveryRootSet(msg.sender, _recoveryRoot, nextRecoveryEpoch);
    }

    /// @notice Self-authorized account call; old roots remain permanently retired.
    function clearRecoveryRoot() external {
        bytes32 oldRoot = recoveryRoots[msg.sender];
        require(oldRoot != bytes32(0), "HashBasedValidator: no recovery root");
        delete recoveryRoots[msg.sender];
        uint256 epoch = ++recoveryEpochs[msg.sender];
        emit RecoveryRootCleared(msg.sender, oldRoot, epoch);
    }

    /**
     * @notice Rotates an account's daily PQ Merkle root using an offline recovery leaf signature.
     * @param account The smart account address to recover.
     * @param newMerkleRoot The new daily 64-leaf Winternitz OTS Merkle root.
     * @param recoverySignature Standard 2400-byte Merkle WOTS signature (leafIndex + public seed + 67 preimages + 6 siblings).
     */
    function recoverMerkleRoot(address account, bytes32 newMerkleRoot, bytes calldata recoverySignature) external {
        bytes32 recRoot = recoveryRoots[account];
        require(recRoot != bytes32(0), "HashBasedValidator: no recovery root");
        require(newMerkleRoot != bytes32(0), "HashBasedValidator: zero new root");
        bytes32 oldRoot = pqPublicKeys[account];
        require(newMerkleRoot != oldRoot, "HashBasedValidator: reuse old root");
        require(
            !usedRoots[account][newMerkleRoot] && !usedRecoveryRoots[account][newMerkleRoot],
            "HashBasedValidator: root already used"
        );
        require(newMerkleRoot != recRoot, "HashBasedValidator: new root matches recovery root");
        require(recoverySignature.length == SIGNATURE_BYTES, "HashBasedValidator: invalid recovery signature length");

        uint256 leafIndex = abi.decode(recoverySignature[0:32], (uint256));
        require(leafIndex < MAX_KEYS, "HashBasedValidator: invalid recovery leaf");
        uint256 recEpoch = recoveryEpochs[account];
        require(!usedRecoveryLeaves[account][recEpoch][leafIndex], "HashBasedValidator: recovery leaf already used");

        uint256 curEpoch = currentEpoch[account];
        bytes32 recoveryDigest = keccak256(
            abi.encode(
                "QUANTUMSAFE_RECOVERY_V3", block.chainid, address(this), account, recEpoch, curEpoch, newMerkleRoot
            )
        );

        bytes32 otsLeaf = _recoverOtsLeaf(
            recoverySignature[64:OTS_END], recoveryDigest, bytes32(recoverySignature[32:64]), leafIndex
        );
        bytes32 calculatedRoot = _calculateMerkleRoot(recoverySignature[OTS_END:SIGNATURE_BYTES], otsLeaf, leafIndex);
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
    function getRecoveryState(address account)
        external
        view
        returns (bytes32 recoveryRoot, uint256 recoveryEpoch, uint256 usedCount)
    {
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
    function validateSignature(address account, bytes32 userOpHash, bytes calldata signature)
        public
        virtual
        override
        returns (uint256 validationData)
    {
        require(msg.sender == account, "HashBasedValidator: caller must be account");

        bytes32 expectedPk = pqPublicKeys[account];
        if (expectedPk == bytes32(0)) {
            return 1;
        }

        if ((signature.length == SIGNATURE_BYTES || signature.length == SIGNATURE_BYTES + 32)) {
            (uint256 vd, uint256 leafIndex, bytes32 nextCommitment, uint256 epoch) =
                _previewMerkleMode(account, expectedPk, userOpHash, signature);
            if (vd != 0) {
                return vd;
            }
            usedLeaves[account][epoch][leafIndex] = true;
            totalConsumed[account]++;
            consumedInEpoch[account][epoch]++;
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
     * @notice Read-only Winternitz OTS check. Simulation only. Does not consume a leaf; do not use it to sign messages.
     */
    function checkSignature(address account, bytes32 userOpHash, bytes calldata signature)
        public
        view
        virtual
        override
        returns (uint256 validationData)
    {
        bytes32 expectedPk = pqPublicKeys[account];
        if (expectedPk == bytes32(0)) {
            return 1;
        }
        if ((signature.length == SIGNATURE_BYTES || signature.length == SIGNATURE_BYTES + 32)) {
            (uint256 vd,,,) = _previewMerkleMode(account, expectedPk, userOpHash, signature);
            return vd;
        }
        return 1;
    }

    function _previewMerkleMode(address account, bytes32 expectedPk, bytes32 userOpHash, bytes calldata signature)
        internal
        view
        returns (uint256 vd, uint256 leafIndex, bytes32 nextCommitment, uint256 epoch)
    {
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

        if (signature.length == SIGNATURE_BYTES + 32) {
            nextCommitment = bytes32(signature[SIGNATURE_BYTES:SIGNATURE_BYTES + 32]);
            if (nextCommitment != bytes32(0)) {
                if (nextCommitment == expectedPk) {
                    return (1, leafIndex, bytes32(0), epoch);
                }
                if (usedRoots[account][nextCommitment] || usedRecoveryRoots[account][nextCommitment]) {
                    return (1, leafIndex, bytes32(0), epoch);
                }
                messageToVerify = keccak256(abi.encode(userOpHash, nextCommitment));
            }
        }

        if (_getRemaining(account, epoch) == 1 && nextCommitment == bytes32(0)) {
            return (1, leafIndex, bytes32(0), epoch);
        }

        bytes32 publicSeed = bytes32(signature[32:64]);
        if (publicSeed == bytes32(0)) return (1, leafIndex, nextCommitment, epoch);
        bytes32 otsLeaf = _recoverOtsLeaf(signature[64:OTS_END], messageToVerify, publicSeed, leafIndex);
        bytes32 calculatedRoot = _calculateMerkleRoot(signature[OTS_END:SIGNATURE_BYTES], otsLeaf, leafIndex);
        if (calculatedRoot != expectedPk) {
            return (1, leafIndex, bytes32(0), epoch);
        }
        return (0, leafIndex, nextCommitment, epoch);
    }

    function _calculateMerkleRoot(bytes calldata proofData, bytes32 leaf, uint256 leafIndex)
        internal
        pure
        returns (bytes32 calculatedRoot)
    {
        calculatedRoot = leaf;
        for (uint256 i = 0; i < MERKLE_DEPTH; i++) {
            bytes32 sibling = bytes32(proofData[i * 32:(i + 1) * 32]);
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
    function _recoverOtsLeaf(bytes calldata sigData, bytes32 messageHash, bytes32 publicSeed, uint256 leafIndex)
        internal
        pure
        returns (bytes32)
    {
        uint8[67] memory digits = computeDigits(messageHash);
        bytes32[67] memory recoveredPkLeaves;

        for (uint256 i = 0; i < DIGIT_COUNT; i++) {
            bytes32 cur = bytes32(sigData[i * 32:(i + 1) * 32]);
            cur = WotsPlus.chain(cur, publicSeed, leafIndex, i, digits[i], 15 - digits[i]);
            recoveredPkLeaves[i] = cur;
        }

        return keccak256(abi.encode(publicSeed, leafIndex, recoveredPkLeaves));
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
        require(leafIndex < MAX_KEYS, "HashBasedValidator: invalid leaf");
        return usedLeaves[account][currentEpoch[account]][leafIndex];
    }

    function _getRemaining(address account, uint256 epoch) internal view returns (uint256) {
        return MAX_KEYS - consumedInEpoch[account][epoch];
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

    /// @dev TEST/CLIENT helper: eth_call only. NEVER broadcast private seeds to this function.
    function computePublicKeyRoot(bytes32[67] calldata seeds, uint256 leafIndex, bytes32 publicSeed)
        external
        pure
        returns (bytes32)
    {
        require(leafIndex < MAX_KEYS, "Index out of range");
        bytes32[67] memory pkLeaves;
        for (uint256 i; i < DIGIT_COUNT; ++i) {
            pkLeaves[i] = WotsPlus.chain(seeds[i], publicSeed, leafIndex, i, 0, 15);
        }
        return keccak256(abi.encode(publicSeed, leafIndex, pkLeaves));
    }

    function computeMerkleRoot(bytes32[MAX_KEYS] memory leaves) external pure returns (bytes32) {
        for (uint256 size = MAX_KEYS; size > 1; size >>= 1) {
            for (uint256 i; i < size / 2; ++i) {
                leaves[i] = keccak256(abi.encodePacked(leaves[i * 2], leaves[i * 2 + 1]));
            }
        }
        return leaves[0];
    }

    function getMerkleProof(bytes32[MAX_KEYS] memory leaves, uint256 leafIndex)
        external
        pure
        returns (bytes32[MERKLE_DEPTH] memory proof)
    {
        require(leafIndex < MAX_KEYS, "Index out of range");
        uint256 size = MAX_KEYS;
        for (uint256 level; level < MERKLE_DEPTH; ++level) {
            proof[level] = leaves[leafIndex ^ 1];
            for (uint256 i; i < size / 2; ++i) {
                leaves[i] = keccak256(abi.encodePacked(leaves[i * 2], leaves[i * 2 + 1]));
            }
            leafIndex >>= 1;
            size >>= 1;
        }
    }

    /// @notice EIP-1271 is disabled for one-time keys: staticcall cannot consume them.
    function supportsMessageSignatures() external pure virtual returns (bool) {
        return false;
    }
}
