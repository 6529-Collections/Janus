"""WD42 policy interface. See POLICY.md for the distinct wire and receipt rules."""
from collections import Counter
import json
import re
import sys

from policy_engine import VERSION, Failure, execute, explain, compare, extension

IDENTIFIER = re.compile(r"[a-z][a-z0-9-]{0,47}")
NUMBER = re.compile(r"0|[1-9][0-9]{0,17}")
ORDERS = ("listed", "least", "rotation", "waiting", "losses", "credit")
ARITY = {"run": 1, "verify": 2, "explain": 2, "compare": 2, "extend": 2}


def need(condition, error="E_SCHEMA"):
    if not condition:
        raise Failure(error)


def identifier(value):
    need(isinstance(value, str) and IDENTIFIER.fullmatch(value))
    return value


def number(value, lower=0):
    need(isinstance(value, str) and NUMBER.fullmatch(value) and int(value) >= lower)
    return int(value)


def fields(row, keys):
    need(isinstance(row, dict) and row.keys() == set(keys.split()))


def array(rows, lower=0, upper=None):
    need(isinstance(rows, list) and lower <= len(rows) and (upper is None or len(rows) <= upper))
    return rows


def unique(rows, key="id"):
    ids = set()
    for row in array(rows):
        need(isinstance(row, dict) and key in row)
        name = identifier(row[key])
        need(name not in ids)
        ids.add(name)
    return ids


def references(items, domain):
    names = [identifier(x) for x in array(items)]
    need(len(names) == len(set(names)) and set(names) <= domain)


def memberships(plan):
    groups = unique(array(plan["groups"], upper=256))
    parents = {}
    for group in plan["groups"]:
        fields(group, "id parents")
        references(group["parents"], groups)
        parents[group["id"]] = group["parents"]
    closure = {}

    def ancestors(name, path):
        need(name not in path)
        if name not in closure:
            family = {name}
            for parent in parents[name]:
                family.update(ancestors(parent, path | {name}))
            closure[name] = family
        return closure[name]

    for group in groups:
        ancestors(group, set())
    people = {}
    unique(array(plan["people"], 1, 10000))
    for person in plan["people"]:
        fields(person, "id groups")
        references(person["groups"], groups)
        people[person["id"]] = set().union(*(closure[g] for g in person["groups"]))
    return groups, people


def check_share(step, work):
    keys = "id op resource cap method order carry rows"
    if "guarantee" in step:
        number(step["guarantee"], 1)
        keys += " guarantee"
    fields(step, keys)
    need(step["method"] in ("hamilton", "dhondt", "webster"))
    need(step["order"] in ORDERS and step["carry"] in ("none", "unused"))
    cap = number(step["cap"])
    if step["method"] != "hamilton":
        work["divisor"] += cap
    for row in array(step["rows"]):
        fields(row, "person weight min max")
        number(row["weight"], 1)
        need(number(row["min"]) <= number(row["max"]))


def check_fund(step, resources, groups, work):
    fields(step, "id op resource mode order rows quotas")
    need(step["mode"] in ("greedy", "count", "score", "priority"))
    need(step["order"] in ORDERS + ("score", "ratio"))
    greedy = step["mode"] == "greedy"
    quotas = set()
    for q in array(step["quotas"]):
        fields(q, "group measure min max")
        need(identifier(q["group"]) in groups and q["measure"] in ("people", "units"))
        pair = q["group"], q["measure"]
        need(pair not in quotas)
        quotas.add(pair)
        need(number(q["min"]) <= number(q["max"]) and (not greedy or q["min"] == "0"))
    for row in array(step["rows"]):
        fields(row, "person score min items")
        number(row["score"])
        low = number(row["min"], 1)
        items = row["items"]
        need(identifier(step["resource"]) in unique(items, "resource"))
        for item in items:
            fields(item, "resource amount")
            need(item["resource"] in resources)
            amount = number(item["amount"], 1)
            if item["resource"] == step["resource"]:
                need(low <= amount and (amount == low or (greedy and len(items) == 1)))
    if not greedy:
        size = len(step["rows"])
        work["subsets"] += 2 ** size if size <= 16 else 131073


def check_match(step, resources, work):
    fields(step, "id op mode rows places")
    need(step["mode"] in ("deferred", "serial"))
    places = unique(step["places"], "resource")
    applicants = unique(step["rows"], "person")
    for place in step["places"]:
        fields(place, "resource priority")
        need(resources.get(place["resource"]) == "seat")
        references(place["priority"], applicants)
        work["edges"] += len(place["priority"])
    for row in step["rows"]:
        fields(row, "person choices")
        references(row["choices"], places)
        work["edges"] += len(row["choices"])


def check_queue(step, people, capacity, work):
    fields(step, "id op resource start until ttl pools events")
    start, until = number(step["start"]), number(step["until"])
    number(step["ttl"], 1)
    need(start <= until)
    unique(step["pools"])
    work["pools"] = len(step["pools"])
    for pool in step["pools"]:
        fields(pool, "id seats order first fallback release conditional")
        need(pool["order"] in ORDERS and pool["conditional"] in ("yes", "no"))
        number(pool["release"], start)
        capacity -= number(pool["seats"], 1)
        for key in ("first", "fallback"):
            references(pool[key], people.keys())
            work["lists"] += len(pool[key])
    need(capacity >= 0)
    for event in array(step["events"]):
        fields(event, "at person action")
        need(identifier(event["person"]) in people)
        need(event["action"] in ("qualify", "accept", "decline", "withdraw"))
        start = number(event["at"], start)
        need(start <= until)
    work["events"] = len(step["events"])


def validate(plan):
    if isinstance(plan, dict) and "janus" in plan:
        need(plan["janus"] == VERSION, "E_VERSION")
    fields(plan, "janus id round resources groups people history steps")
    identifier(plan["id"])
    current = number(plan["round"], 1)
    unique(array(plan["resources"], 1, 32))
    resources, capacities = {}, {}
    for r in plan["resources"]:
        fields(r, "id kind precision capacity limit")
        need(r["kind"] in ("right", "duty", "seat"))
        need(number(r["precision"]) <= (0 if r["kind"] == "seat" else 18))
        resources[r["id"]] = r["kind"]
        capacities[r["id"]] = number(r["capacity"])
        number(r["limit"])
    groups, people = memberships(plan)
    seen = set()
    for h in array(plan["history"], upper=100000):
        fields(h, "person resource round received used")
        need(identifier(h["person"]) in people and identifier(h["resource"]) in resources)
        need(number(h["round"], 1) < current and number(h["used"]) <= number(h["received"]))
        key = h["person"], h["resource"], h["round"]
        need(key not in seen)
        seen.add(key)
    unique(array(plan["steps"], 1, 64))
    work = Counter()
    for step in plan["steps"]:
        op = step.get("op")
        if op == "share":
            check_share(step, work)
        elif op == "fund":
            check_fund(step, resources, groups, work)
        elif op == "match":
            check_match(step, resources, work)
        else:
            need(op == "queue" and len(plan["steps"]) == 1)
            need(identifier(step.get("resource")) in resources)
            check_queue(step, people, capacities[step["resource"]], work)
        if op != "match":
            need(identifier(step["resource"]) in resources)
        if op != "queue":
            need(unique(step["rows"], "person") <= people.keys())
            work["applicants"] += len(step["rows"])
    bounds = dict(subsets=131072, divisor=100000, pools=128, events=30000,
                  lists=100000, edges=200000, applicants=100000)
    need(all(work[k] <= v for k, v in bounds.items()), "E_LIMIT")
    return people


def pairs(items):
    result = dict(items)
    need(len(result) == len(items), "E_JSON")
    return result


def decode(raw):
    def invalid(_):
        raise Failure("E_JSON")

    try:
        # Preserve JSON number type without conversion to a bounded float or int.
        value = json.loads(raw.decode("utf-8"), object_pairs_hook=pairs, parse_constant=invalid,
                           parse_int=lambda _: object(), parse_float=lambda _: object())
        todo = [value]
        while todo:
            node = todo.pop()
            if isinstance(node, str):
                node.encode("utf-8")
            elif isinstance(node, dict):
                todo.extend(node.keys())
                todo.extend(node.values())
            elif isinstance(node, list):
                todo.extend(node)
        return value
    except (UnicodeError, ValueError):
        raise Failure("E_JSON") from None


def request(args, files=False):
    try:
        need(isinstance(args, list) and args and isinstance(args[0], str)
             and ARITY.get(args[0]) == len(args) - 1, "E_USAGE")
        op, *values = args
        if files:
            for i in range(1 if op == "explain" else len(values)):
                with open(values[i], "rb") as f:
                    values[i] = decode(f.read())
        if op == "explain":
            identifier(values[1])
        p = values[0]
        first = execute(p, validate(p))
        if op == "run":
            return first
        q = values[1]
        if op == "verify":
            return {"status": "matched" if first == q else "disagreement"}
        if op == "explain":
            need(any(x["id"] == q for x in p["people"]), "E_REF")
            return explain(p, first, q)
        second = execute(q, validate(q))
        if op == "compare":
            return compare(p, first, q, second)
        return extension(p, q, second)
    except OSError:
        return {"error": "E_IO"}
    except Failure as exc:
        return {"error": str(exc)}
    except (MemoryError, RecursionError):
        return {"status": "exhausted"}


def emit(result):
    sys.stdout.buffer.write(json.dumps(result, separators=(",", ":")).encode() + b"\n")
    sys.stdout.buffer.flush()


if __name__ == "__main__":
    if sys.argv[1:] == ["batch"]:
        for line in sys.stdin.buffer:
            try:
                emit(request(decode(line)))
            except Failure as exc:
                emit({"error": str(exc)})
            except (MemoryError, RecursionError):
                emit({"status": "exhausted"})
    else:
        result = request(sys.argv[1:], files=True)
        emit(result)
        sys.exit(int("error" in result or result.get("status") in ("disagreement", "exhausted")))
