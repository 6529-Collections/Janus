"""Check the WD42 structural schemas independently of policy execution."""
from copy import deepcopy
from itertools import chain
import json

from jsonschema import Draft202012Validator
from policy_cases import ROOT, examples, extra_seat, histories, mixed, policy, scenarios


def validator(kind):
    path = ROOT / "schema" / f"policy-{kind}.schema.json"
    schema = json.loads(path.read_bytes())
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


def replace(document, path, value):
    result = deepcopy(document)
    target = result
    for key in path[:-1]:
        target = target[key]
    target[path[-1]] = value
    return result


def object_mutations(value, path=()):
    # Each object is closed. Try an undeclared property and each missing required key.
    if isinstance(value, dict):
        yield path, dict(value, extra="0")
        for key, child in value.items():
            if key != "guarantee":
                yield path, {k: v for k, v in value.items() if k != key}
            yield from object_mutations(child, (*path, key))
    if isinstance(value, list) and value:
        yield from object_mutations(value[0], (*path, 0))


def check_objects(schema, value):
    count = 0
    for path, change in object_mutations(value):
        bad = replace(value, path, change) if path else change
        assert not schema.is_valid(bad), (path, change)
        count += 1
    return count


def main():
    plan, request, response = map(validator, ("plan", "request", "response"))
    samples = dict(examples())
    mutations = 0
    for sample in samples.values():
        plan.validate(sample)
        mutations += check_objects(plan, sample)
        mutations += check_objects(response, policy.request(["run", sample]))

    checks = 0
    for args in chain(scenarios(), histories(), mixed(), extra_seat()):
        result = policy.request(args)
        response.validate(result)
        # Mixed step fixtures include an unknown reference with valid JSON types.
        if result.get("error") != "E_SCHEMA":
            assert request.is_valid(args) == (result.get("error") not in ("E_USAGE", "E_VERSION")), args
        checks += 1

    a, b = samples["schools"], samples["serial"]
    for args in (["compare", a, b], ["explain", a, "b"]):
        mutations += check_objects(response, policy.request(args))
    # B follows A on the form but outranks A at X. Row position is not school priority.
    report = policy.request(["explain", a, "b"])
    assert report["context"] == [{"step": "admit", "applicants": "3", "selected": "2", "ahead": "1"}]
    assert report["decisions"][0]["awards"] == [{"resource": "x", "amount": "1"}]

    for candidate in (None, False, 42, "string", [], {"bad": "receipt"}):
        args = ["verify", a, candidate]
        request.validate(args)
        assert policy.request(args) == {"status": "disagreement"}
    for args in (["run", a, a], ["explain", a, 1], ["explain", a, "b\n"],
                 ["verify", a], ["extend", a, False], ["compare", {}, b], ["unknown", a]):
        assert not request.is_valid(args)
    for code in ("E_JSON", "E_IO", "E_UNSUPPORTED", "E_LIMIT", "E_INFEASIBLE", "E_EVENT"):
        response.validate({"error": code})
    response.validate({"status": "exhausted"})
    for bad in ({"error": "E_OTHER"}, {"status": "usage"}, {"status": "matched", "extra": "0"},
                {"error": "E_IO", "status": "exhausted"}):
        assert not response.is_valid(bad)

    invalid = [
        ("schools", ("id",), "a"*49),
        ("schools", ("id",), "a\n"),
        ("schools", ("round",), "0"),
        ("schools", ("resources",), []),
        ("schools", ("resources", 0, "precision"), "1"),
        ("schools", ("resources", 0, "capacity"), "1"*19),
        ("schools", ("steps", 0, "rows", 0, "choices"), ["x", "x"]),
        ("hours", ("steps", 0, "guarantee"), "0"),
        ("hours", ("steps", 0, "rows", 0, "weight"), "0"),
        ("hours", ("steps", 0, "cap"), "01"),
        ("hours", ("steps", 0, "carry"), False),
        ("rotation", ("history", 0, "used"), -1),
        ("research", ("steps", 0, "mode"), "greedy"),
        ("research", ("steps", 0, "rows", 0, "items"), []),
        ("research", ("steps", 0, "quotas", 0, "measure"), "seats"),
        ("opening", ("steps",), samples["opening"]["steps"] + a["steps"]),
        ("opening", ("steps", 0, "pools", 0, "conditional"), True),
        ("opening", ("steps", 0, "events", 0, "action"), "retract"),
    ]
    for key, path, value in invalid:
        bad = replace(samples[key], path, value)
        assert not plan.is_valid(bad) and not request.is_valid(["run", bad]), (key, path)
        assert policy.request(["run", bad]) == {"error": "E_SCHEMA"}
    for path, value in [(("planHash",), "F"*64), (("planHash",), "0"*64+"\n"),
                        (("decisions", 0, "reason"), "offered"),
                        (("decisions", 0, "awards", 0, "amount"), "0"),
                        (("balances", 0, "held"), 0)]:
        assert not response.is_valid(replace(policy.request(["run", a]), path, value)), path
    # A reference can pass structural validation yet name an absent resource.
    absent = replace(a, ("steps", 0, "rows", 0, "choices"), ["absent"])
    plan.validate(absent)
    assert policy.request(["run", absent]) == {"error": "E_SCHEMA"}
    print(f"Three policy schemas, {checks} exchanges and {mutations} closed-object mutations passed.")


if __name__ == "__main__":
    main()
