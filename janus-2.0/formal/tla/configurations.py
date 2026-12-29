"""Finite TLC configurations and expected graph sizes. No Java dependency."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BASE = (ROOT / "Lifecycle.cfg").read_text(encoding="utf8")
CONFIGS = {
    "credit": (ROOT / "Credit.cfg").read_text(encoding="utf8"),
    "offers": (ROOT / "Offers.cfg").read_text(encoding="utf8"),
    "reuse": BASE.replace("{a, b, c}", "{a, b}").replace("Capacity = 2", "Capacity = 1").replace('"fixed"', '"generations"'),
    "draw": (ROOT / "Draw.cfg").read_text(encoding="utf8"),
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
    "credit": (141, 7),
    "offers": (25424, 20),
    "reuse": (18022, 19),
    "draw": (147412, 25),
    "joint": (20790, 12),
    "journals": (7062, 11),
    "generations": (492310, 20),
    "combined": (1049, 12),
    "release": (58, 6),
    "two": (112235, 15), "three": (433678, 19),
    "clock": (595013, 18), "handover": (261999, 17),
}
