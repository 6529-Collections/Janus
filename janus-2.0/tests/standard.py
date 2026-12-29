"""Check current texts and report differences from the original trial inputs."""
from hashlib import sha256
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = ("STANDARD", "OPERATIONS", "IDENTITY", "INVENTORY", "EXTERNAL", "6529CHAIN", "POLICY")


def check_readme():
    sys.path.insert(0, str(ROOT / "formal/tla"))
    from configurations import CONFIGS, EXPECTED

    text = (ROOT.parent / "README.md").read_text(encoding="utf8")
    edition = re.search(r"Working Draft (\d+)\*\*", text)[1]
    intro = (ROOT / "README.md").read_text(encoding="utf8")
    for mark in (f"Seven normative texts define WD{edition}.", f"WD24 through WD{edition} retain"):
        if mark not in intro:
            raise ValueError(f"Wrong guide edition, expected {mark}")
    for filename in ("../EXAMPLES.md", "ISSUER.md", "PROCESS.md", "STRESS.md",
                     "formal/README.md", "formal/PROPERTIES.md", "independent/README.md"):
        content = (ROOT / filename).read_text(encoding="utf8")
        if f"Working Draft {edition}" not in content:
            raise ValueError(f"Wrong guide edition in {filename}")
        if filename == "../EXAMPLES.md" and f"Janus 2.0 WD{edition}, document format" not in content:
            raise ValueError("Wrong template edition")
    for name in FILES:
        if f"Working Draft {edition}**" not in (ROOT / (name + ".md")).read_text(encoding="utf8"):
            raise ValueError(f"Wrong edition in {name}")
    row = next(line for line in text.splitlines() if line.startswith("| Model-checked with TLC |"))
    if CONFIGS.keys() != EXPECTED.keys() or re.findall(r"\b\d+\b", row.split("|")[3]) != [str(len(CONFIGS))]:
        raise ValueError("Check the README count against the TLC configurations")
    lifecycle = sum("CONSTANT" in cfg and "LastRevision" in cfg for cfg in CONFIGS.values())
    guide = (ROOT / "formal/README.md").read_text(encoding="utf8")
    register = (ROOT / "formal/PROPERTIES.md").read_text(encoding="utf8")
    if f"{lifecycle} lifecycle configurations" not in guide or f"{lifecycle} checked configurations" not in register:
        raise ValueError("Check both lifecycle configuration counts")
    for states, _ in EXPECTED.values():
        if f"{states:,}" not in guide:
            raise ValueError(f"Missing TLC state count {states}")
    if f"{sum(states for states, _ in EXPECTED.values()):,} distinct states" not in guide:
        raise ValueError("Check total state count")
    links = re.findall(r"\[([^\]]+)\]\(([^()]+\.lean)#L(\d+)\)", text)
    targets = {"Every award row": "execute_eligible", "exact grants": "grant_exact",
               "execution trace": "evaluation_trace", "execute_accounting": "execute_accounting"}
    if not targets.keys() <= {label for label, _, _ in links}:
        raise ValueError("Missing Lean theorem link")
    targets.update({"limit parser": "limitField", "accounting theorem": "execute_accounting",
                    "eligibility proof": "execute_eligible", "exact grant theorem": "grant_exact",
                    "limit_malformed and limit_omitted": "limit_malformed", "settlement theorems": "rounds_settle"})
    for guide in (ROOT.parent / "README.md", ROOT / "formal/README.md", ROOT / "formal/PROPERTIES.md"):
        body = guide.read_text(encoding="utf8")
        for label, path, number in re.findall(r"\[([^\]]+)\]\(([^()]+\.lean)#L(\d+)\)", body):
            lines = (guide.parent / path).read_text(encoding="utf8").splitlines()
            name = targets.get(label, label)
            if not re.search(r"\b(?:theorem|def)\s+" + re.escape(name) + r"\b", lines[int(number) - 1]):
                raise ValueError(f"Expected {name} at {path} line {number}")


def check():
    check_readme()
    manifest = json.loads((ROOT / "standard.json").read_bytes())
    actual = {name + ".md": sha256((ROOT / (name + ".md")).read_bytes().replace(b"\r\n", b"\n")).hexdigest()
              for name in FILES}
    if actual != manifest:
        raise ValueError("Current normative text hashes have changed. Update standard.json after review.")
    frozen = (ROOT / "trials/wd42/standard.json").read_bytes().replace(b"\r\n", b"\n")
    if sha256(frozen).hexdigest() != "5a3406088647d2893eeab9fab204c407dc715acf757a5bb2dd5c8a692d856bdd":
        raise ValueError("The WD42 trial manifest must retain the seven original text hashes")
    raw = (ROOT / "trials/wd23/standard.json").read_bytes().replace(b"\r\n", b"\n")
    if sha256(raw).hexdigest() != "10dfb677730b8757e075bed2949ea2580a49ab6bfedfcc7e4036c8652711b91e":
        raise ValueError("The WD23 trial manifest must retain the hashes the author received")
    trial = json.loads(raw)
    if trial.keys() != actual.keys() - {"POLICY.md"}:
        raise ValueError("Incomplete independent trial manifest")
    changes = sorted(name for name in actual if actual[name] != trial.get(name))
    print("Changed since the WD23 trial:", changes)


if __name__ == "__main__":
    check()
