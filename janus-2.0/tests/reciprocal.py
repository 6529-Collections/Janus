"""Replay each direct command from the independent WD20 tests."""
import json
from pathlib import Path
import subprocess
import tempfile

from interop import ROOT, batch, difference, reference

TRIAL = ROOT / "trials" / "wd20"


def check():
    if not __debug__:
        raise SystemExit("Run with assertions enabled")
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp).resolve()
        subprocess.run(["node", TRIAL / "capture.cjs", directory], check=True, stdin=subprocess.DEVNULL)
        requests = json.loads((directory / "requests.json").read_bytes())
        assert len(requests) == 569
        commands = [cmd for cmd, _ in requests]
        responses = batch(ROOT / "independent" / "reader.py", commands)
        for (cmd, js), other in zip(requests, responses, strict=True):
            ref = reference(cmd)
            assert not difference(cmd[0], ref, other), cmd
            assert not difference(cmd[0], ref, js), cmd
        print("Both Python readers agree with all 569 JavaScript requests.")


if __name__ == "__main__":
    check()
