"""Replay each direct command from the independent WD21 tests."""
import json
from pathlib import Path
import subprocess
import tempfile

from interop import ROOT, batch, difference, reference

TRIAL = ROOT / "trials" / "wd21"


def check():
    if not __debug__:
        raise SystemExit("Run with assertions enabled")
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp).resolve()
        subprocess.run(["node", TRIAL / "capture.cjs", directory], check=True, stdin=subprocess.DEVNULL)
        requests = json.loads((directory / "requests.json").read_bytes())
        assert len(requests) == 366
        commands = [cmd for cmd, _ in requests]
        responses = batch(ROOT / "independent" / "reader.py", commands)
        oversized = []
        for (cmd, js), other in zip(requests, responses, strict=True):
            ref = reference(cmd)
            assert not difference(cmd[0], ref, other), cmd
            if js.get("status") != "limit":
                assert not difference(cmd[0], ref, js), cmd
                continue
            # Two deliberate resource controls share a 16 MiB + 1 whitespace file.
            path = Path(cmd[-1])
            assert path.parent == directory and path.read_bytes() == b" " * (16 * 1024**2 + 1)
            if cmd[0] == "plan":
                assert ref == {"error": "E_JSON"} and js == {"ok": False, "status": "limit"}
            else:
                assert cmd[0] == "verify" and cmd[2] == "--links"
                assert ref["status"] == "unavailable" and ref["failedLink"]["reason"] == "missing"
                expected = dict(ref, status="limit")
                del expected["failedLink"]
                assert not difference(cmd[0], expected, js)
            oversized.append((cmd, ref))

        assert [cmd[0] for cmd, _ in oversized] == ["plan", "verify"]
        boundary = directory / "boundary"
        boundary.write_bytes(b" " * (16 * 1024**2))
        commands = [[*cmd[:-1], str(boundary)] for cmd, _ in oversized]
        for reader in (ROOT / "independent/reader.py", TRIAL / "reader.cjs", ROOT / "replay.py"):
            for (cmd, expected), got in zip(oversized, batch(reader, commands), strict=True):
                assert not difference(cmd[0], expected, got)
        print("364 shared verdicts, two resource refusals and two exact boundary checks passed.")


if __name__ == "__main__":
    check()
