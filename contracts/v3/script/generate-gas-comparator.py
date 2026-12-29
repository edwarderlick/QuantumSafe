from pathlib import Path
root = Path(__file__).resolve().parents[1]
text = (root / "src/validators/HashBasedValidator.sol").read_text()
text = text.replace('import "../interfaces/IValidator.sol";', 'import "../../src/interfaces/IValidator.sol";')
text = text.replace('import "./WotsPlus.sol";', 'import "../../src/validators/WotsPlus.sol";')
text = text.replace('contract HashBasedValidator is', 'contract HashBasedValidator16 is')
text = text.replace('MERKLE_DEPTH = 6', 'MERKLE_DEPTH = 4')
(root / "test/bench/HashBasedValidator16.sol").write_text(
    "// TEST-ONLY depth-4 comparator generated from v3. NEVER deploy this benchmark.\n" + text)
