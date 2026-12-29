"""Select formal checks from the PR merge commit, always relative to the repo."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ".github/workflows/replay.yml"


def git(root, *args):
    return subprocess.run(["git", *args], cwd=root, capture_output=True, check=True).stdout


def select(root, event, head="HEAD"):
    if event != "pull_request":
        return True, True
    changed = git(root, "diff", "--name-only", "--no-renames", "-z", head + "^1", head, "--")
    paths = changed.split(b"\0")
    return (any(p.startswith(b"janus-2.0/") or p == WORKFLOW.encode() for p in paths),
            any(p.startswith(b"janus-2.0/formal/tla/") or p in (
                b"janus-2.0/POLICY.md", b"janus-2.0/STANDARD.md", b"janus-2.0/INVENTORY.md", b"janus-2.0/EXTERNAL.md", WORKFLOW.encode()) for p in paths))


def test():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        git(root, "init", "-q")

        def commit():
            git(root, "add", "-A")
            git(root, "-c", "user.name=Test", "-c", "user.email=test@example.org",
                "commit", "--no-gpg-sign", "-q", "--allow-empty", "-m", "fixture")

        commit()
        assert select(root, "workflow_dispatch") == (True, True)
        try:
            select(root, "pull_request")
        except subprocess.CalledProcessError:
            pass
        else:
            raise AssertionError("missing parent must fail the job")
        for path, expected in [("README.md", (False, False)), (WORKFLOW, (True, True)),
                               ("janus-2.0/replay.py", (True, False)),
                               ("janus-2.0/STANDARD.md", (True, True)),
                               ("janus-2.0/POLICY.md", (True, True)),
                               ("janus-2.0/INVENTORY.md", (True, True)),
                               ("janus-2.0/EXTERNAL.md", (True, True)),
                               ("janus-2.0/formal/tla/Journals.tla", (True, True))]:
            target = root / path
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_bytes(b"example")
            commit()
            assert select(root, "pull_request") == expected
        target.rename(root / "moved")
        commit()
        assert select(root, "pull_request") == (True, True)
        print("Formal check selection passed")


if __name__ == "__main__":
    if sys.argv[1:] == ["--test"]:
        if not __debug__:
            raise SystemExit("Run tests without Python optimization")
        test()
    else:
        lean, tlc = select(ROOT, os.environ["GITHUB_EVENT_NAME"])
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf8") as output:
            print("check=" + str(lean).lower(), file=output)
            print("tlc=" + str(tlc).lower(), file=output)
