"""Replay each direct command from the independent WD19 tests."""
import json
from pathlib import Path
import subprocess
import tempfile

from interop import ROOT, batch, difference, reference

TRIAL = ROOT / "trials" / "wd19"


def check():
    if not __debug__:
        raise SystemExit("Run with assertions enabled")
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp).resolve()
        subprocess.run(["node", TRIAL / "capture.cjs", directory], check=True, stdin=subprocess.DEVNULL)
        requests = json.loads((directory / "requests.json").read_bytes())
        assert len(requests) == 288
        commands = [cmd for cmd, _ in requests]
        responses = batch(ROOT / "independent" / "reader.py", commands)
        for (cmd, js), other in zip(requests, responses, strict=True):
            ref = reference(cmd)
            assert not difference(cmd[0], ref, other), cmd
            assert not difference(cmd[0], ref, js), cmd
        print("Both Python readers agree with all 288 JavaScript requests.")


if __name__ == "__main__":
    check()
