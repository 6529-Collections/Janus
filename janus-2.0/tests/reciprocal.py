"""Replay each distinct direct command from the independent WD17 tests."""
import json
from pathlib import Path
import subprocess
import tempfile

from interop import ROOT, batch, difference, reference

TRIAL = ROOT / "trials" / "wd17"
LIMIT = 32 * 1024 * 1024


def check():
    if not __debug__:
        raise SystemExit("Run with assertions enabled")
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp).resolve()
        subprocess.run(["node", TRIAL / "capture.cjs", directory], check=True, stdin=subprocess.DEVNULL)
        requests = json.loads((directory / "requests.json").read_bytes())
        assert len(requests) == 971
        large, = [p for p in directory.iterdir() if p.stat().st_size == LIMIT + 1]
        commands = [cmd for cmd, _ in requests]
        standalone = ROOT / "independent" / "reader.py"
        replies = batch(standalone, commands)
        controls = []
        observed = []
        # The trial reader refuses this file before parsing. Keep the exact
        # refusal tests and repeat them at the last supported byte count.
        boundary = directory / "at-limit"
        boundary.write_bytes(large.read_bytes()[:LIMIT])
        for (cmd, js), other in zip(requests, replies, strict=True):
            ref = reference(cmd)
            assert not difference(cmd[0], ref, other), cmd
            if js.get("status") == "limit":
                assert not js["ok"] and str(large) in cmd
                observed.append((cmd[0], ref.get("status", ref.get("error"))))
                controls.append([str(boundary) if arg == str(large) else arg for arg in cmd])
            else:
                assert not difference(cmd[0], ref, js), cmd
        assert observed == [
            ("plan", "E_JSON"), ("verify", "unavailable"), ("verify", "integrity"),
            ("verify-claims", "unavailable"), ("verify-replacement", "integrity"),
        ], observed
        print("Both Python readers agree on 971 requests. JavaScript agrees on 966 and refuses five above 32 MiB.")
        answers = [reference(c) for c in controls]
        for reader in (standalone, TRIAL / "reader.cjs"):
            for cmd, ref, out in zip(controls, answers, batch(reader, controls), strict=True):
                assert ref.get("status") != "limit" and not difference(cmd[0], ref, out), cmd
        print("All three readers agree on the five controls at 32 MiB.")


if __name__ == "__main__":
    check()
