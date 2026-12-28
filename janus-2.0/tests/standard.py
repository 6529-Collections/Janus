"""Check the frozen normative texts, allowing Git checkout line endings."""
from hashlib import sha256
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = ("STANDARD", "OPERATIONS", "IDENTITY", "INVENTORY", "EXTERNAL", "6529CHAIN")


def check():
    manifest = json.loads((ROOT / "trials/wd20/standard.json").read_bytes())
    actual = {name + ".md": sha256((ROOT / (name + ".md")).read_bytes().replace(b"\r\n", b"\n")).hexdigest()
              for name in FILES}
    if actual != manifest:
        raise ValueError("Normative texts differ from the WD20 independent trial")
    print("All six WD20 texts match the trial")


if __name__ == "__main__":
    check()
