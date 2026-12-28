"""Check current texts and report differences from the original trial inputs."""
from hashlib import sha256
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = ("STANDARD", "OPERATIONS", "IDENTITY", "INVENTORY", "EXTERNAL", "6529CHAIN")


def check():
    manifest = json.loads((ROOT / "standard.json").read_bytes())
    actual = {name + ".md": sha256((ROOT / (name + ".md")).read_bytes().replace(b"\r\n", b"\n")).hexdigest()
              for name in FILES}
    if actual != manifest:
        raise ValueError("Current normative text hashes have changed. Update standard.json after review.")
    raw = (ROOT / "trials/wd23/standard.json").read_bytes().replace(b"\r\n", b"\n")
    if sha256(raw).hexdigest() != "10dfb677730b8757e075bed2949ea2580a49ab6bfedfcc7e4036c8652711b91e":
        raise ValueError("The WD23 trial manifest must retain the hashes the author received")
    trial = json.loads(raw)
    if trial.keys() != actual.keys():
        raise ValueError("Incomplete independent trial manifest")
    changes = sorted(name for name in actual if actual[name] != trial[name])
    print("Changed since the WD23 trial:", changes)


if __name__ == "__main__":
    check()
