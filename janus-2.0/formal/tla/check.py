"""Check the finite state space. Negative controls must fail the named invariant."""
import os
import hashlib
from pathlib import Path
import re
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor

from configurations import CONFIGS, EXPECTED

ROOT = Path(__file__).resolve().parent
JAR = Path(os.environ["TLA2TOOLS"]).resolve(strict=True)
if hashlib.sha256(JAR.read_bytes()).hexdigest() != "660e7b331afbf57249801377f8352d12d953c838bf94e1dedd6b4c42bc6766c8":
    raise ValueError("Expected tla2tools.jar from TLA+ tools 1.8.0")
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
    for fault, check in (("early", "Authorized"), ("rank", "Authorized"),
                         ("stale", "Current"), ("clip", "Closed"), ("shrink", "GrossAward"),
                         ("forget", "NoRepeat"), ("forget", "Outstanding"),
                         ("none", "NoClip"), ("none", "NoReissue"),
                         ("none", "NoRace"), ("none", "NoRank")):
        yield "credit", fault, check
    for fault, check in (("late", "TimelyOffer"), ("unverified", "Condition"),
                         ("overbook", "Capacity"), ("reuse", "Once"), ("skip", "Order"),
                         ("none", "NoPromotion"), ("none", "NoFallback")):
        yield "offers", fault, check
    for fault, check in (("missing", "Complete"), ("oneHead", "Current"), ("lateWrite", "Current"),
                         ("swapped", "Bound"), ("none", "NoInterleaving"), ("none", "NoStale"),
                         ("none", "NoBoth"), ("lengthOnly", "Current"), ("none", "NoFork")):
        yield "journals", fault, check
    for fault, check in (("staleBook", "BookCurrent"), ("skipFirst", "JournalsCurrent"),
                         ("skipSecond", "JournalsCurrent"), ("open", "Sealed"),
                         ("routeReleased", "NoReleasedRoute"), ("releaseRouted", "NoReleasedRoute"),
                         ("forget", "KeepReleases"), ("ignoreTerms", "Terms"), ("none", "NoMixedRelease"),
                         ("none", "NoReleaseRace"), ("none", "NoJointRelease"),
                         ("claimClosed", "ClaimCurrent"), ("claimBook", "ClaimCurrent"),
                         ("claimHead", "ClaimCurrent"), ("none", "NoStaleBook"),
                         ("none", "NoStaleHead"), ("none", "NoIndependent"),
                         ("none", "NoFreshClaim"), ("wrongWinner", "Winner"), ("none", "NoRace"),
                         ("none", "NoLateClaim"), ("none", "NoSecond")):
        yield "joint", fault, check
    yield "two", "erase", "KeepRoutes"
    yield "combined", "erase", "KeepRoute"
    yield "joint", "erase", "KeepHeads"
    for fault, check in (("skipLate", "Cancellation"), ("none", "NoLateRequired"),
                         ("missingAsLate", "Policy"), ("none", "NoMissing"), ("none", "NoLateMalformed"),
                         ("oneCause", "Policy"), ("earlyFree", "WaitForRecord"),
                         ("missingTime", "WaitForRecord"), ("none", "NoUnknownTime"),
                         ("none", "NoPartial"), ("none", "NoBothCauses"), ("none", "NoDelayedClose"),
                         ("revoke", "Absorbing"), ("resurrect", "Absorbing"),
                         ("abandon", "Honored"), ("skip", "Triggered"), ("unfixed", "Fixed"), ("known", "Future"), ("known", "Fresh"),
                         ("substitute", "Bound"), ("retry", "NoRetry"),
                         ("afterReport", "NoRetry"), ("afterLapse", "NoRetry"),
                         ("early", "Timely"), ("freeEarly", "Held"), ("afterGap", "NoRetry"),
                         ("none", "NoGap"), ("none", "NoMixedGap"), ("none", "NoExpiry"), ("none", "NoNoticeGap"),
                         ("lostNotice", "Scheduled"), ("atDeadline", "Advance"),
                         ("ignoreGap", "Cancellation"), ("earlyGap", "GapClosed"), ("falseGap", "GapClosed"),
                         ("lateNotice", "Scheduled"), ("earlyExpiry", "Scheduled"), ("atCutoff", "Advance"),
                         ("sameDecision", "Advance"), ("noEvidence", "Cancellation"), ("lateCancel", "Cancellation"), ("none", "NoDeferred"),
                         ("unobserved", "Published"), ("none", "NoSecondFailure"),
                         ("none", "NoInvalidRecovery"), ("misreport", "Published"), ("none", "NoLateReport"), ("none", "NoInvalid"),
                         ("policy", "Policy"), ("none", "NoFailure"),
                         ("choice", "Determined"), ("discard", "NoDiscard"),
                         ("none", "NoLapse"), ("none", "NoClosure"),
                         ("late", "Timely"), ("none", "NoBoundary"), ("none", "NoRecovery")):
        yield "draw", fault, check
    yield "reuse", "stock", "Supply"
    yield "clock", "stock", "Supply"
    for fault, check in (("stale", "CurrentHead"), ("window", "Window"), ("routed", "Binding"),
                         ("prefix", "Prefix"), ("partial", "Binding"), ("none", "NoFresh"),
                         ("rollback", "Cumulative"), ("sum", "Capacity"),
                         ("none", "NoSecond"), ("none", "NoRace"), ("none", "NoCarry")):
        yield "combined", fault, check
    for fault, check in (("noCapture", "Captured"), ("undated", "Dated"), ("twice", "Single"), ("unsigned", "Authorized"),
                         ("claimed", "Authorized"), ("disputed", "CheckDispute"), ("lateDispute", "Authorized"), ("none", "NoPendingDispute"),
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
    module = {"credit": "Credit", "offers": "Offers", "draw": "Draw", "joint": "Joint",
              "journals": "Journals", "release": "Release", "combined": "Handover"}.get(profile, "Lifecycle")
    config = CONFIGS[profile].replace('"none"', f'"{fault}"')
    if check:
        action = check in ACTIONS or check in {
            "WaitForRecord", "KeepRoutes", "KeepRoute", "KeepHeads", "Absorbing", "Honored", "Triggered", "KeepReleases",
            "NoRetry", "NoDiscard", "CheckDispute", "Cancellation", "NoDeferred", "Advance", "Scheduled",
        } or (profile, check) == ("draw", "Timely")
        kind = "PROPERTY" if action else "INVARIANT"
        config = re.sub(r"(?m)^PROPERT(?:Y|IES) .*", "", config)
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
            label = "Action property" if action else "Invariant"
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
    with ThreadPoolExecutor(max_workers=3) as executor:
        for result in executor.map(run, cases()):
            print(*result, flush=True)
