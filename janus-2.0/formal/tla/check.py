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
BASE = (ROOT / "Lifecycle.cfg").read_text(encoding="utf8")
CONFIGS = {
    "joint": (ROOT / "Joint.cfg").read_text(encoding="utf8"),
    "journals": (ROOT / "Journals.cfg").read_text(encoding="utf8"),
    "combined": (ROOT / "Handover.cfg").read_text(encoding="utf8"),
    "release": (ROOT / "Release.cfg").read_text(encoding="utf8"),
    "two": BASE,
    "three": BASE.replace("LastRevision = 2", "LastRevision = 3"),
    "clock": BASE.replace('"fixed"', '"shared"'),
    "generations": BASE.replace("{a, b, c}", "{a, b}").replace('"fixed"', '"generations"'),
    "handover": BASE.replace("LastRevision = 2", "LastRevision = 1").replace('"fixed"', '"handover"'),
}
EXPECTED = {
    "joint": (4010, 12),
    "journals": (7062, 11),
    "generations": (505262, 20),
    "combined": (1049, 12),
    "release": (54, 6),
    "two": (112235, 15), "three": (433678, 19),
    "clock": (595013, 18), "handover": (274797, 17),
}
CONTROLS = {
    "duplicate": "Shape", "wrongHead": "Authorized", "terms": "Carry",
    "stock": "Supply", "double": "Once", "old": "Current", "close": "Serialized",
    "drop": "Carry", "publish": "Authorized", "claimDisputed": "Carry",
    "releaseClaimed": "Carry", "early": "Timely", "late": "Timely",
}
STATES = {
    "NoExpiryCorrection": "generations", "NoAfterExpiry": "generations",
    "NoSecondGeneration": "generations", "NoMixed": "generations",
    "NoStaleOffer": "two", "NoResolvedRelease": "three",
    "NoCorrection": "two", "NoContested": "two", "NoHandover": "handover",
}
ACTIONS = {
    "NoWithdrawal": "two", "NoReopen": "two",
    "NoOpeningClaim": "clock", "NoLateRefusal": "clock",
    "NoGapRefusal": "handover", "NoStaleRefusal": "handover",
}


def cases():
    for profile in CONFIGS:
        yield profile, "none", ""
    for fault, check in (("missing", "Complete"), ("oneHead", "Current"), ("lateWrite", "Current"),
                         ("swapped", "Bound"), ("none", "NoInterleaving"), ("none", "NoStale"),
                         ("none", "NoBoth"), ("lengthOnly", "Current"), ("none", "NoFork")):
        yield "journals", fault, check
    for fault, check in (("staleBook", "BookCurrent"), ("skipFirst", "JournalsCurrent"),
                         ("skipSecond", "JournalsCurrent"), ("open", "Sealed"),
                         ("claimClosed", "ClaimCurrent"), ("claimBook", "ClaimCurrent"),
                         ("claimHead", "ClaimCurrent"), ("none", "NoStaleBook"),
                         ("none", "NoStaleHead"), ("none", "NoIndependent"),
                         ("none", "NoFreshClaim"), ("wrongWinner", "Winner"), ("none", "NoRace"),
                         ("none", "NoLateClaim"), ("none", "NoSecond")):
        yield "joint", fault, check
    yield "clock", "stock", "Supply"
    for fault, check in (("stale", "CurrentHead"), ("window", "Window"), ("routed", "Binding"),
                         ("prefix", "Prefix"), ("partial", "Binding"), ("none", "NoFresh"),
                         ("rollback", "Cumulative"), ("sum", "Capacity"),
                         ("none", "NoSecond"), ("none", "NoRace"), ("none", "NoCarry")):
        yield "combined", fault, check
    for fault, check in (("undated", "Dated"), ("twice", "Single"), ("unsigned", "Authorized"),
                         ("claimed", "Authorized"), ("disputed", "Authorized"),
                         ("excess", "Quantity"), ("excessDebit", "Conserved"),
                         ("none", "NoPartialReuse"), ("none", "NoFullReuse")):
        yield "release", fault, check
    for fault, check in CONTROLS.items():
        yield "clock" if check == "Timely" else "two", fault, check
    # Exercise paused writes at the handover as well as with a fixed clock.
    yield "generations", "revive", "Timely"
    yield "generations", "oldest", "Timely"
    yield "generations", "restart", "Timely"
    yield "handover", "stock", "Supply"
    yield "handover", "old", "Current"
    yield "handover", "cutoff", "Timely"
    yield "handover", "reset", "Timely"
    yield "handover", "gap", "Timely"
    yield "handover", "priorWindow", "Timely"
    for check, profile in {**STATES, **ACTIONS}.items():
        yield profile, "none", check


def run(case):
    profile, fault, check = case
    module = {"joint": "Joint", "journals": "Journals", "release": "Release", "combined": "Handover"}.get(profile, "Lifecycle")
    config = CONFIGS[profile].replace('"none"', f'"{fault}"')
    if check:
        kind = "PROPERTY" if check in ACTIONS else "INVARIANT"
        config = re.sub(r"INVARIANTS .*", f"{kind} {check}", config)
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        (d / f"{module}.cfg").write_text(config, encoding="utf8")
        (d / f"{module}.tla").write_bytes((ROOT / f"{module}.tla").read_bytes())
        p = subprocess.run(["java", "-Xmx1g", "-cp", str(JAR), "tlc2.TLC", "-workers", "1",
                            "-seed", "6529", "-config", f"{module}.cfg", f"{module}.tla"],
                           cwd=d, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                           stderr=subprocess.STDOUT, timeout=240)
        log = p.stdout.decode("utf8", "replace")
        if check:
            label = "Action property" if check in ACTIONS else "Invariant"
            ok = p.returncode != 0 and f"{label} {check} is violated" in log
        else:
            stats = re.search(r"([0-9,]+) distinct states found, 0 states left on queue", log)
            depth = re.search(r"depth of the complete state graph search is (\d+)", log)
            observed = (int(stats[1].replace(",", "")), int(depth[1])) if stats and depth else None
            ok = not p.returncode and "No error has been found" in log and observed == EXPECTED[profile]
        if not ok:
            raise RuntimeError((case, p.returncode, log[-1500:]))
        return (profile, fault, check or "all", *[line for line in log.splitlines()
                if "states generated," in line or "depth of the complete" in line])


if __name__ == "__main__":
    if CONFIGS.keys() != EXPECTED.keys():
        raise ValueError("Missing state space count")
    readme = (ROOT.parents[2] / "README.md").read_text(encoding="utf8")
    if f"| {len(CONFIGS)} finite configurations" not in readme:
        raise ValueError("Update the TLC configuration count in the root README")
    with ThreadPoolExecutor(max_workers=3) as executor:
        for result in executor.map(run, cases()):
            print(*result, flush=True)
