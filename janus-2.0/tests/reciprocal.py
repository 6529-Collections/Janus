"""Run the JavaScript implementer's own cases through both Python readers."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

from interop import ROOT, batch, difference, reference

TRIAL = ROOT / "trials" / "wd15"


def check():
    if not __debug__:
        raise SystemExit("Enable assertions")
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp).resolve()
        subprocess.run(["node", TRIAL / "capture.cjs", directory], check=True, stdin=subprocess.DEVNULL)
        requests = json.loads((directory / "requests.json").read_bytes())
        assert len(requests) == 545
        # Three requests intentionally exceed this implementation's depth boundary.
        raw = b"[" * 200 + b"true" + b"]" * 200
        deep = directory / hashlib.sha256(raw).hexdigest()
        assert deep.read_bytes() == raw
        limited = [(cmd, out) for cmd, out in requests if str(deep) in cmd and out.get("status") == "limit"]
        assert len(limited) == 3
        commands = [cmd for cmd, _ in requests]
        for name in ("reference", "independent"):
            actual = ([reference(cmd) for cmd in commands] if name == "reference"
                      else batch(ROOT / "independent" / "reader.py", commands))
            depth = []
            for (cmd, expected), got in zip(requests, actual, strict=True):
                if str(deep) in cmd and expected.get("status") == "limit":
                    depth.append(got.get("status", got.get("error")))
                else:
                    assert not difference(cmd[0], expected, got), (name, cmd)
            assert depth == ["E_SCHEMA", "unavailable", "disagreement"], depth
            print(name, "542 matches and 3 documented depth differences")

        control = directory / "shallow.json"
        control.write_bytes(b"[" * 100 + b"true" + b"]" * 100)
        commands = [[str(control) if token == str(deep) else token for token in cmd] for cmd, _ in limited]
        for reader in (ROOT / "independent" / "reader.py", TRIAL / "reader.cjs"):
            for cmd, got in zip(commands, batch(reader, commands), strict=True):
                ref = reference(cmd)
                assert ref.get("status") != "limit" and not difference(cmd[0], ref, got), cmd
        print("All three readers agree on the three controls at depth 100")


if __name__ == "__main__":
    check()
