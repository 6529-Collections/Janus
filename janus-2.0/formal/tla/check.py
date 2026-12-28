"""Check the finite state space. Negative controls must fail the named invariant."""
import os
import hashlib
from pathlib import Path
import re
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor

ROOT = Path(__file__).resolve().parent
JAR = Path(os.environ["TLA2TOOLS"]).resolve(strict=True)
if hashlib.sha256(JAR.read_bytes()).hexdigest() != "660e7b331afbf57249801377f8352d12d953c838bf94e1dedd6b4c42bc6766c8":
    raise ValueError("Expected tla2tools.jar from TLA+ tools 1.8.0")
CFG = (ROOT / "Lifecycle.cfg").read_text(encoding="utf8")
EXPECTED = {"none": (97856, 15), "three": (354598, 19)}
CASES = [
    ("none", ""), ("three", ""), ("duplicate", "Shape"), ("wrongHead", "Authorized"),
    ("terms", "Carry"), ("none", "NoStaleOffer"), ("three", "NoResolvedRelease"), ("stock", "Supply"), ("double", "Once"),
    ("old", "Current"), ("close", "Serialized"), ("drop", "Carry"),
    ("publish", "Authorized"), ("none", "NoCorrection"), ("none", "NoContested"),
]

def run(case):
    fault, invariant = case
    if fault == "three":
        config = CFG.replace("LastRevision = 2", "LastRevision = 3")
    else:
        config = CFG.replace('"none"', f'"{fault}"')
    if invariant:
        config = re.sub(r"INVARIANTS .*", "INVARIANT " + invariant, config)
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        (d / "Lifecycle.cfg").write_text(config, encoding="utf8")
        (d / "Lifecycle.tla").write_bytes((ROOT / "Lifecycle.tla").read_bytes())
        p = subprocess.run(["java", "-Xmx1g", "-cp", str(JAR), "tlc2.TLC", "-workers", "1",
                            "-seed", "6529", "-config", "Lifecycle.cfg", "Lifecycle.tla"],
                           cwd=d, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                           stderr=subprocess.STDOUT, timeout=240)
        log = p.stdout.decode("utf8", "replace")
        if invariant:
            ok = p.returncode != 0 and f"Invariant {invariant} is violated" in log
        else:
            stats = re.search(r"([0-9,]+) distinct states found, 0 states left on queue", log)
            depth = re.search(r"depth of the complete state graph search is (\d+)", log)
            observed = (int(stats[1].replace(",", "")), int(depth[1])) if stats and depth else None
            ok = not p.returncode and "No error has been found" in log and observed == EXPECTED[fault]
        if not ok:
            raise RuntimeError((case, p.returncode, log[-1500:]))
        return (fault, invariant or "all", *[line for line in log.splitlines()
                if "states generated," in line or "depth of the complete" in line])

if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=3) as executor:
        for result in executor.map(run, CASES):
            print(*result, flush=True)
