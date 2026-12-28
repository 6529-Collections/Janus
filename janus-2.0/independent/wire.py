"""WD23 transport, common scalar rules and inventory identities."""
import hashlib
import json
import re

VERSION = "2.0-wd23"
MAX = (1 << 256) - 1
U64 = (1 << 64) - 1
U128 = (1 << 128) - 1
ZERO = "0" * 64
LIMIT = 64 * 1024 * 1024
INVALID_NUMBER = object()


class Reject(Exception):
    """An invalid wire document."""


class Stop(Exception):
    """An incomplete execution or failed verification."""


def require(ok, code="E_SCHEMA"):
    if not ok:
        raise Reject(code)


def read(path):
    try:
        with open(path, "rb") as stream:
            # Bound each allocation as well as the total for small batch inputs.
            parts = []
            remaining = LIMIT + 1
            while remaining:
                part = stream.read(min(65536, remaining))
                if not part:
                    return b"".join(parts)
                parts.append(part)
                remaining -= len(part)
            raise Stop("limit")
    except (ValueError, OSError):
        raise Stop("unavailable") from None


def pairs(items):
    names = set()
    for key, _ in items:
        require(key not in names, "E_JSON")
        names.add(key)
    return dict(items)


def validate_unicode(obj, depth=0, *, batch=False):
    if isinstance(obj, (list, dict)):
        require(batch or depth < 128, "E_JSON")
    if isinstance(obj, str):
        obj.encode("utf-8")
    elif isinstance(obj, dict):
        for k, v in obj.items():
            validate_unicode(k)
            validate_unicode(v, depth + 1, batch=batch)
    elif isinstance(obj, list):
        for v in obj:
            validate_unicode(v, depth + 1, batch=batch)


def invalid_constant(_):
    raise Reject("E_JSON")


def parse(data, *, batch=False):
    try:
        doc = json.loads(data.decode("utf-8"), object_pairs_hook=pairs,
                         parse_constant=invalid_constant, parse_float=lambda _: INVALID_NUMBER,
                         parse_int=lambda _: INVALID_NUMBER)
        validate_unicode(doc, batch=batch)
        return doc
    except RecursionError:
        if batch:
            raise
        raise Reject("E_JSON") from None
    except ValueError:
        raise Reject("E_JSON") from None


def canonical(obj):
    if isinstance(obj, dict):
        return {k: canonical(obj[k]) for k in sorted(obj, key=lambda k: k.encode("utf-16-be"))}
    if isinstance(obj, list):
        return [canonical(v) for v in obj]
    if obj is None or obj is INVALID_NUMBER:
        raise ValueError("not digestible")
    return obj


def sha(data):
    return hashlib.sha256(data).hexdigest()


def digest(obj):
    try:
        return sha(json.dumps(canonical(obj), ensure_ascii=False, separators=(",", ":")).encode())
    except ValueError:
        return None


def version(doc):
    if isinstance(doc, dict) and "janus" in doc:
        require(doc["janus"] == VERSION, "E_VERSION")


def fields(obj, necessary, allowed=""):
    required = set(necessary.split())
    require(isinstance(obj, dict) and required <= obj.keys() <= required.union(allowed.split()))


def array(a, empty=False):
    require(isinstance(a, list) and (empty or a))
    return a


def choice(value, options):
    require(value in options.split())
    return value


def matches(s, pattern):
    return isinstance(s, str) and re.fullmatch(pattern, s) is not None


def ident(s):
    require(matches(s, "[a-z][a-z0-9_-]{0,63}"))
    return s


def text(s):
    require(isinstance(s, str) and s)


def unsigned(s, positive=False):
    require(matches(s, "[1-9][0-9]*|0") and (not positive or s != "0"))


def uint(s, low=0, high=MAX):
    unsigned(s)
    require(len(s) <= 78 and low <= int(s) <= high)
    return int(s)


def signed(s):
    require(matches(s, "-?[1-9][0-9]*|0") and len(s) <= 79 and abs(int(s)) <= MAX)
    return int(s)


def b32(s):
    require(matches(s, "[a-f0-9]{64}"))


def domain(c, envelope=False):
    if matches(c, "6529:[a-f0-9]{64}"):
        return "native"
    if matches(c, "external:[a-f0-9]{64}") and c[9:] != ZERO:
        return "external"
    unsigned(c, True)
    if not envelope:
        uint(c)
    return "evm"


def valid_address(s, network=None):
    d = domain(network) if network else None
    return ((d in (None, "evm") and matches(s, "0x[a-f0-9]{40}") and s[2:] != "0"*40)
            or (d in (None, "native") and matches(s, "[a-f0-9]{64}") and s != ZERO)
            or (d in (None, "external") and matches(s, "x:[a-f0-9]{64}") and s[2:] != ZERO))


def address(s, network="1"):
    require(valid_address(s, network))


def position(x):
    return (int(x["at"]), int(x.get("index", "0")))


def unique(values, code="E_DUPLICATE"):
    seen = set()
    for v in values:
        require(v not in seen, code)
        seen.add(v)


def unit(u, network, envelope=False):
    require(isinstance(u, dict))
    k = choice(u.get("kind"), "spot right native erc20 erc721 erc1155 coin6529 nft6529")
    extra = {"spot": "id", "right": "id", "native": "decimals", "erc20": "contract decimals",
             "erc721": "contract tokenId", "erc1155": "contract tokenId",
             "coin6529": "assetId decimals", "nft6529": "workId classIndex serial"}
    fields(u, "kind " + extra[k])
    d = domain(network, envelope)
    if "id" in u:
        ident(u["id"])
        return MAX
    if not envelope:
        require(d == ("native" if k.endswith("6529") else "evm"))
    if "contract" in u:
        address(u["contract"])
    if "tokenId" in u:
        unsigned(u["tokenId"]) if envelope else uint(u["tokenId"])
    if "assetId" in u:
        b32(u["assetId"])
    if "decimals" in u:
        uint(u["decimals"], 0, 18 if k == "coin6529" and not envelope else 255)
    if k == "nft6529":
        b32(u["workId"])
        if envelope:
            unsigned(u["classIndex"], True)
            unsigned(u["serial"])
        else:
            uint(u["classIndex"], 1, 255)
            uint(u["serial"], 0, U64)
        return U64 if u["serial"] == "0" else 1
    return {"erc721": 1, "coin6529": U128}.get(k, MAX)


def asset_key(c, u):
    return (c, u["kind"], *(u.get(k) for k in ("id", "contract", "tokenId", "assetId",
                                                "workId", "classIndex", "serial")))


def currency(t):
    if t["kind"] == "balances":
        return t["snapshot"]["chain"], t["asset"]
    return t["state"]["chain"], {"kind": "coin6529", "decimals": t["decimals"], "assetId": t["assetId"]}


def raw(row):
    return row if isinstance(row, str) else row["address"]


def records(plan):
    return (t for t in plan["inputs"] if t["kind"] == "record")
