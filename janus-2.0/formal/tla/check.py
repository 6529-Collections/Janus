"""Check the finite state space. Negative controls must fail the named invariant."""
import os
from pathlib import Path
import re
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor

ROOT = Path(__file__).resolve().parent
JAR = Path(os.environ["TLA2TOOLS"]).resolve(strict=True)
CFG = (ROOT / "Lifecycle.cfg").read_text(encoding="utf8")
CASES = [
    ("none", ""), ("stock", "Supply"), ("double", "Once"),
    ("old", "Current"), ("close", "Serialized"), ("drop", "Carry"),
    ("publish", "Authorized"), ("none", "NoCorrection"), ("none", "NoContested"),
]

def run(case):
    fault, invariant = case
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
            ok = not p.returncode and "No error has been found" in log and "0 states left on queue" in log
        if not ok:
            raise RuntimeError((case, p.returncode, log[-1500:]))
        return (fault, invariant or "all", *[line for line in log.splitlines()
                if "distinct states found" in line or "depth of the complete" in line])

if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=3) as executor:
        for result in executor.map(run, CASES):
            print(*result, flush=True)
