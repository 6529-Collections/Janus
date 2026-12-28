"""Replay each direct command from the independent WD23 tests."""
import json
from pathlib import Path
import subprocess
import tempfile

from interop import ROOT, batch, difference, reference

TRIAL = ROOT / "trials" / "wd23"


def check():
    if not __debug__:
        raise SystemExit("Run with assertions enabled")
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp).resolve()
        subprocess.run(["node", TRIAL / "capture.cjs", directory], check=True, stdin=subprocess.DEVNULL)
        requests = json.loads((directory / "requests.json").read_bytes())
        assert len(requests) == 393
        commands = [cmd for cmd, _ in requests]
        responses = batch(ROOT / "independent" / "reader.py", commands)
        for (cmd, js), other in zip(requests, responses, strict=True):
            ref = reference(cmd)
            assert not difference(cmd[0], ref, other), cmd
            assert not difference(cmd[0], ref, js), cmd
        print("All 393 independent commands agree.")
        check_size(directory)


def check_size(directory):
    # The standalone Python reader has a 64 MiB limit. Verify the distinction
    # between an unreadable parent and one that exceeds the local size limit.
    boundary = directory / "boundary"
    child = str(ROOT / "vectors/consolation.plan.json")
    commands = [["plan", str(boundary)], ["verify", child, "--links", str(boundary)]]
    readers = (TRIAL / "reader.cjs", ROOT / "independent/reader.py")
    for size in (16 * 1024**2, 16 * 1024**2 + 1, 64 * 1024**2, 64 * 1024**2 + 1):
        boundary.write_bytes(b" " * size)
        expected = [reference(cmd) for cmd in commands]
        assert expected[0] == {"error": "E_JSON"}
        assert expected[1]["status"] == "unavailable" and expected[1]["failedLink"]["reason"] == "missing"
        for reader in readers:
            targets = [dict(r) for r in expected]
            if reader.suffix == ".py" and size > 64 * 1024**2:
                targets[0] = {"ok": False, "status": "limit"}
                targets[1]["status"] = "limit"
                del targets[1]["failedLink"]
            for (mode, *_), ref, got in zip(commands, targets, batch(reader, commands), strict=True):
                assert not difference(mode, ref, got), (size, reader, mode, got)
    print("Direct and ancestry checks passed at and one byte above 16 and 64 MiB.")


if __name__ == "__main__":
    check()
