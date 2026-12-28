"use strict";
const {
  Rejection,
  ensure,
  obj,
  str,
  keys,
  sha,
  canon,
  has,
  equal,
  decode,
  read,
  batch,
} = require("./wire.cjs");
const V = "2.0-wd42",
  B = BigInt;
const id = (x) => ensure(str(x) && /^[a-z][a-z0-9-]{0,47}$/.test(x));
const num = (x, min = 0n) => {
  ensure(str(x) && /^(0|[1-9]\d{0,17})$/.test(x) && B(x) >= min);
  return B(x);
};
const pos = (x) => num(x, 1n);
const bounds = (r) => ensure(num(r.min) <= num(r.max));
const choice = (x, list) => ensure(list.split(" ").includes(x));
const orders = "listed least rotation waiting losses credit";
const unique = (a, k, lo = 0, hi = Infinity) => {
  ensure(Array.isArray(a) && a.length >= lo && a.length <= hi);
  const m = new Map();
  for (const r of a) {
    if (k) ensure(obj(r));
    const v = k ? r[k] : r;
    id(v);
    ensure(!m.has(v));
    m.set(v, r);
  }
  return m;
};
const refs = (a, m) => {
  unique(a);
  for (const x of a) ensure(m.has(x));
};
const by = (a, k) => new Map(a.map((x) => [x[k], x]));
const min = (...args) => args.reduce((a, b) => (a < b ? a : b));
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function validate(p) {
  if (obj(p) && has(p, "janus")) ensure(p.janus === V, "E_VERSION");
  keys(p, "janus id round resources groups people history steps");
  id(p.id);
  const round = pos(p.round);
  const resources = unique(p.resources, "id", 1, 32),
    groups = unique(p.groups, "id", 0, 256),
    people = unique(p.people, "id", 1, 10000),
    steps = unique(p.steps, "id", 1, 64);
  for (const r of p.resources) {
    keys(r, "id kind precision capacity limit");
    choice(r.kind, "right seat duty");
    ensure(num(r.precision) <= (r.kind === "seat" ? 0n : 18n));
    num(r.capacity);
    num(r.limit);
  }
  for (const g of p.groups) {
    keys(g, "id parents");
    refs(g.parents, groups);
  }
  const ancestors = new Map();
  function upwards(g) {
    if (ancestors.has(g)) {
      ensure(ancestors.get(g));
      return ancestors.get(g);
    }
    ancestors.set(g, null);
    const a = new Set([g]);
    for (const par of groups.get(g).parents)
      for (const x of upwards(par)) a.add(x);
    ancestors.set(g, a);
    return a;
  }
  for (const g of groups.keys()) upwards(g);
  const members = new Map();
  for (const x of p.people) {
    keys(x, "id groups");
    refs(x.groups, groups);
    const merged = new Set();
    for (const g of x.groups)
      for (const parent of ancestors.get(g)) merged.add(parent);
    members.set(x.id, merged);
  }
  ensure(Array.isArray(p.history) && p.history.length <= 100000);
  const hist = new Map();
  for (const r of p.history) {
    keys(r, "person resource round received used");
    ensure(
      people.has(r.person) &&
        resources.has(r.resource) &&
        pos(r.round) < round &&
        num(r.used) <= num(r.received),
    );
    const k = r.person + "/" + r.resource;
    if (!hist.has(k))
      hist.set(k, {
        total: 0n,
        last: 0n,
        credit: 0n,
        losses: 0n,
        wait: 0n,
        applied: new Map(),
      });
    const h = hist.get(k);
    ensure(!h.applied.has(r.round));
    h.applied.set(r.round, r.received);
    h.total += B(r.received);
    h.credit += B(r.received) - B(r.used);
    if (B(r.received) && B(r.round) > h.last) h.last = B(r.round);
  }
  for (const h of hist.values()) {
    for (const [r, qty] of h.applied)
      if (!B(qty) && B(r) > h.last) {
        h.losses++;
        if (round - B(r) > h.wait) h.wait = round - B(r);
      }
    h.streak = 0n;
    while (h.applied.get(String(round - h.streak - 1n)) === "0") h.streak++;
  }
  let search = 0,
    divisors = 0n,
    entries = 0,
    applicants = 0,
    pools = 0,
    events = 0,
    lists = 0;
  for (const s of steps.values()) {
    choice(s.op, "share fund match queue");
    if (s.op !== "match") ensure(resources.has(s.resource));
    let rows;
    if (s.op !== "queue") {
      rows = unique(s.rows, "person");
      applicants += rows.size;
      for (const x of rows.keys()) ensure(people.has(x));
    }
    switch (s.op) {
      case "share":
        keys(s, "id op resource cap method order carry rows", "guarantee");
        if (has(s, "guarantee")) pos(s.guarantee);
        num(s.cap);
        choice(s.order, orders);
        choice(s.carry, "none unused");
        choice(s.method, "hamilton dhondt webster");
        if (s.method !== "hamilton") divisors += B(s.cap);
        for (const r of s.rows) {
          keys(r, "person weight min max");
          pos(r.weight);
          bounds(r);
        }
        break;
      case "fund": {
        keys(s, "id op resource mode order rows quotas");
        choice(s.mode, "greedy count score priority");
        choice(s.order, orders + " score ratio");
        if (s.mode !== "greedy") search += 2 ** rows.size;
        for (const r of s.rows) {
          keys(r, "person score min items");
          num(r.score);
          pos(r.min);
          const items = unique(r.items, "resource", 1);
          for (const x of r.items) {
            keys(x, "resource amount");
            ensure(resources.has(x.resource));
            pos(x.amount);
          }
          ensure(items.has(s.resource));
          const full = items.get(s.resource).amount;
          ensure(
            B(r.min) <= B(full) &&
              (r.min === full || (s.mode === "greedy" && items.size === 1)),
          );
        }
        ensure(Array.isArray(s.quotas));
        const seen = new Set();
        for (const q of s.quotas) {
          keys(q, "group measure min max");
          ensure(groups.has(q.group));
          choice(q.measure, "people units");
          bounds(q);
          const k = q.group + "/" + q.measure;
          ensure(!seen.has(k) && (s.mode !== "greedy" || q.min === "0"));
          seen.add(k);
        }
        break;
      }
      case "match": {
        keys(s, "id op mode rows places");
        choice(s.mode, "deferred serial");
        const places = unique(s.places, "resource");
        for (const x of s.places) {
          keys(x, "resource priority");
          ensure(resources.get(x.resource)?.kind === "seat");
          refs(x.priority, rows);
          entries += x.priority.length;
        }
        for (const r of s.rows) {
          keys(r, "person choices");
          refs(r.choices, places);
          entries += r.choices.length;
        }
        break;
      }
      case "queue": {
        keys(s, "id op resource start until ttl pools events");
        ensure(steps.size === 1 && num(s.start) <= num(s.until));
        pos(s.ttl);
        pools = unique(s.pools, "id").size;
        let seats = 0n;
        for (const pool of s.pools) {
          keys(pool, "id seats order first fallback release conditional");
          seats += pos(pool.seats);
          choice(pool.order, orders);
          choice(pool.conditional, "yes no");
          ensure(num(pool.release) >= B(s.start));
          refs(pool.first, people);
          refs(pool.fallback, people);
          lists += pool.first.length + pool.fallback.length;
        }
        ensure(
          seats <= B(resources.get(s.resource).capacity) &&
            Array.isArray(s.events),
        );
        events = s.events.length;
        let prev = B(s.start);
        for (const x of s.events) {
          keys(x, "at person action");
          ensure(
            num(x.at) >= prev && B(x.at) <= B(s.until) && people.has(x.person),
          );
          choice(x.action, "qualify accept decline withdraw");
          prev = B(x.at);
        }
      }
    }
  }
  ensure(
    p.steps.every(
      (s) => s.op !== "fund" || s.mode === "greedy" || s.rows.length <= 16,
    ) &&
      search <= 131072 &&
      divisors <= 100000n &&
      entries <= 200000 &&
      applicants <= 100000 &&
      pools <= 128 &&
      events <= 30000 &&
      lists <= 100000,
    "E_LIMIT",
  );
  return { hist, members, resources };
}

// Binary heap ordered by the comparison provided by a step.
function heap(before) {
  const a = [];
  function push(x) {
    let i = a.length;
    while (i) {
      const j = (i - 1) >> 1;
      if (!before(x, a[j])) break;
      a[i] = a[j];
      i = j;
    }
    a[i] = x;
  }
  function pop() {
    const top = a[0],
      x = a.pop();
    if (a.length) {
      let i = 0;
      while (2 * i + 1 < a.length) {
        let j = 2 * i + 1;
        if (j + 1 < a.length && before(a[j + 1], a[j])) j++;
        if (!before(a[j], x)) break;
        a[i] = a[j];
        i = j;
      }
      a[i] = x;
    }
    return top;
  }
  return { push, pop, size: () => a.length };
}
function apportion(rows, budget, method) {
  for (const r of rows) {
    budget -= r.units;
    ensure(r.units <= r.max && budget >= 0n, "E_INFEASIBLE");
  }
  const active = rows.filter((r) => r.units < r.max);
  if (method !== "hamilton") {
    const d = (r) => (method === "dhondt" ? 1n : 2n) * r.units + 1n;
    const q = heap(
      (a, b) => (cmp(b.w * d(a), a.w * d(b)) || a.rank - b.rank) < 0,
    );
    active.forEach(q.push);
    while (q.size() && budget-- > 0n) {
      const r = q.pop();
      if (++r.units < r.max) q.push(r);
    }
    return;
  }
  // Saturate in increasing headroom per weight. Every removal can only raise the residual ratio.
  const gap = (r) => r.max - r.units;
  active.sort((a, b) => cmp(gap(a) * b.w, gap(b) * a.w));
  let weight = active.reduce((sum, r) => sum + r.w, 0n),
    i = 0;
  while (i < active.length && gap(active[i]) * weight <= budget * active[i].w) {
    const r = active[i++];
    budget -= gap(r);
    weight -= r.w;
    r.units = r.max;
  }
  const remaining = active.slice(i);
  let left = budget;
  for (const r of remaining) {
    const n = r.w * budget;
    r.units += n / weight;
    left -= n / weight;
    r.rem = n % weight;
  }
  remaining.sort((a, b) => cmp(b.rem, a.rem) || a.rank - b.rank);
  for (const r of remaining) {
    if (!left) break;
    r.units++;
    left--;
  }
}

function execute(p) {
  const { hist, members, resources } = validate(p);
  const balance = new Map(p.resources.map((r) => [r.id, B(r.capacity)])),
    held = new Map(),
    spent = new Map();
  const decisions = [],
    log = [];
  const room = (x, u) =>
    B(resources.get(u).limit) - (spent.get(x + "/" + u) ?? 0n);
  const history = (x, u, k) =>
    hist.get(x + "/" + u)?.[
      { least: "total", rotation: "last", waiting: "wait" }[k] ?? k
    ] ?? 0n;
  const priority = (a, b, order, u) => {
    if (order === "listed") return 0;
    if (order === "score") return cmp(b.score, a.score);
    if (order === "ratio") return cmp(b.score * a.full, a.score * b.full);
    return (
      cmp(history(a.person, u, order), history(b.person, u, order)) *
      (order === "least" || order === "rotation" ? 1 : -1)
    );
  };
  for (const s of p.steps) {
    const u = s.resource,
      out = new Map();
    function give(person, rank, reason, items = new Map()) {
      const awards = [];
      for (const resource of resources.keys()) {
        const amount = items.get(resource);
        if (!amount) continue;
        const k = person + "/" + resource;
        balance.set(resource, balance.get(resource) - amount);
        spent.set(k, (spent.get(k) ?? 0n) + amount);
        awards.push({ resource, amount: String(amount) });
      }
      out.set(person, {
        step: s.id,
        person,
        rank: String(rank),
        reason,
        awards,
      });
    }
    const order = (rows) =>
      rows
        .slice()
        .sort((a, b) => priority(a, b, s.order, u))
        .map((r, i) => ({ ...r, rank: i + 1 }));
    if (s.op === "share") {
      const rows = order(s.rows).map((r) => ({
        person: r.person,
        rank: r.rank,
        w: B(r.weight),
        units:
          s.guarantee &&
          history(r.person, u, "streak") >= B(s.guarantee) &&
          r.min === "0"
            ? 1n
            : B(r.min),
        max: min(
          room(r.person, u),
          B(r.max) +
            (s.carry === "unused" ? history(r.person, u, "credit") : 0n),
        ),
      }));
      apportion(rows, min(B(s.cap), balance.get(u)), s.method);
      for (const r of rows)
        give(
          r.person,
          r.rank,
          !r.max
            ? "ceiling"
            : !r.units
              ? "unfunded"
              : r.units === r.max
                ? "filled"
                : "partial",
          new Map([[u, r.units]]),
        );
    } else if (s.op === "fund") {
      const quotas = s.quotas.map((q) => ({
        ...q,
        min: B(q.min),
        max: B(q.max),
        used: 0n,
      }));
      const rows = order(
        s.rows.map((r) => {
          const items = new Map(r.items.map((x) => [x.resource, B(x.amount)]));
          return {
            person: r.person,
            min: B(r.min),
            score: B(r.score),
            items,
            full: items.get(u),
          };
        }),
      );
      const applies = (r, q) => members.get(r.person).has(q.group);
      if (s.mode === "greedy") {
        for (const r of rows) {
          let possible = min(r.full, balance.get(u), room(r.person, u));
          for (const q of quotas)
            if (applies(r, q)) {
              if (q.measure === "units")
                possible = min(possible, q.max - q.used);
              else if (q.max === q.used) possible = 0n;
            }
          for (const [v, n] of r.items)
            if (v !== u && (balance.get(v) < n || room(r.person, v) < n))
              possible = 0n;
          if (possible < r.min) give(r.person, r.rank, "capacity");
          else {
            for (const q of quotas)
              if (applies(r, q))
                q.used += q.measure === "people" ? 1n : possible;
            r.items.set(u, possible);
            give(
              r.person,
              r.rank,
              possible === r.full ? "full" : "partial",
              r.items,
            );
          }
        }
      } else {
        for (const r of rows) {
          r.groups = quotas.filter((q) => applies(r, q));
          r.fits = [...r.items].every(([v, n]) => n <= room(r.person, v));
        }
        let best = -1n,
          selected;
        const remain = new Map(balance);
        function search(i, score, mask) {
          if (i === rows.length) {
            if (score > best && quotas.every((q) => q.used >= q.min)) {
              best = score;
              selected = mask;
            }
            return;
          }
          const r = rows[i],
            delta = (q) => (q.measure === "people" ? 1n : r.full);
          if (
            r.fits &&
            r.groups.every((q) => q.used + delta(q) <= q.max) &&
            [...r.items].every(([v, n]) => remain.get(v) >= n)
          ) {
            for (const [v, n] of r.items) remain.set(v, remain.get(v) - n);
            for (const q of r.groups) q.used += delta(q);
            search(
              i + 1,
              score +
                (s.mode === "count" ? 1n : s.mode === "score" ? r.score : 0n),
              mask | (1 << i),
            );
            for (const q of r.groups) q.used -= delta(q);
            for (const [v, n] of r.items) remain.set(v, remain.get(v) + n);
          }
          search(i + 1, score, mask);
        }
        search(0, 0n, 0);
        ensure(best >= 0n, "E_INFEASIBLE");
        for (const r of rows)
          if (selected & (1 << (r.rank - 1)))
            give(r.person, r.rank, "full", r.items);
          else give(r.person, r.rank, "excluded");
      }
    } else if (s.op === "match") {
      const pairs = new Map();
      const places = new Map(
        s.places.map((x) => {
          const priority = new Map(x.priority.map((a, i) => [a, i]));
          return [
            x.resource,
            {
              priority,
              holds: heap(
                (a, b) => priority.get(a.person) > priority.get(b.person),
              ),
            },
          ];
        }),
      );
      const queue = s.rows.map((r) => ({ ...r, next: 0 }));
      for (let i = 0; i < queue.length; i++) {
        const r = queue[i];
        while (r.next < r.choices.length) {
          const v = r.choices[r.next++],
            { priority, holds } = places.get(v);
          if (!priority.has(r.person) || !room(r.person, v)) continue;
          if (s.mode === "serial" && holds.size() >= balance.get(v)) continue;
          pairs.set(r.person, v);
          holds.push(r);
          if (holds.size() > balance.get(v)) {
            const reject = holds.pop();
            pairs.delete(reject.person);
            queue.push(reject);
          }
          break;
        }
      }
      s.rows.forEach(({ person }, i) =>
        give(
          person,
          i + 1,
          pairs.has(person) ? "assigned" : "unmatched",
          new Map([[pairs.get(person), 1n]]),
        ),
      );
    } else {
      const active = new Set(),
        seen = new Map(),
        offers = [];
      const times = new Set([
        B(s.start),
        B(s.until),
        ...s.events.map((e) => B(e.at)),
      ]);
      const pools = s.pools.map((x) => {
        const sort = (list) =>
          list
            .slice()
            .sort((a, b) => priority({ person: a }, { person: b }, x.order, u));
        const first = sort(x.first),
          list = [...new Set([...first, ...sort(x.fallback)])];
        const release = B(x.release);
        if (release <= B(s.until)) times.add(release);
        for (const person of release <= B(s.until) ? list : first)
          active.add(person);
        return {
          id: x.id,
          conditional: x.conditional === "yes",
          free: B(x.seats),
          release,
          list,
          n: first.length,
          i: 0,
        };
      });
      const fixed = [...times].sort(cmp),
        ttl = B(s.ttl);
      let f = 0,
        d = 0,
        e = 0,
        t;
      function enter(o, state) {
        o.state = state;
        if (["expired", "declined", "withdrawn"].includes(state)) o.pool.free++;
        log.push({ at: String(t), pool: o.pool.id, person: o.person, state });
      }
      function refill() {
        if (resources.get(u).limit === "0") return;
        for (const pool of pools) {
          const n = t < pool.release ? pool.n : pool.list.length;
          while (pool.free && pool.i < n) {
            const person = pool.list[pool.i++];
            if (seen.has(person)) continue;
            pool.free--;
            const o = { person, pool, rank: pool.i, deadline: t + ttl };
            offers.push(o);
            seen.set(person, o);
            enter(o, pool.conditional ? "pending" : "ready");
          }
        }
      }
      while (f < fixed.length) {
        t = offers[d]?.deadline < fixed[f] ? offers[d].deadline : fixed[f++];
        while (offers[d]?.deadline === t) {
          const o = offers[d++];
          if (o.state === "pending" || o.state === "ready") enter(o, "expired");
        }
        refill();
        while (s.events[e] && B(s.events[e].at) === t) {
          const x = s.events[e++],
            o = seen.get(x.person);
          const transition = {
            pending: { qualify: "ready", decline: "declined" },
            ready: { accept: "accepted", decline: "declined" },
            accepted: { withdraw: "withdrawn" },
          };
          const next = transition[o?.state]?.[x.action];
          ensure(next, "E_EVENT");
          enter(o, next);
          refill();
        }
      }
      held.set(
        u,
        B(
          offers.filter((o) => o.state === "pending" || o.state === "ready")
            .length,
        ),
      );
      for (const { id: x } of p.people) {
        const o = seen.get(x);
        give(
          x,
          o?.rank ?? 0,
          o?.state ?? (active.has(x) ? "waiting" : "inactive"),
          new Map([[u, o?.state === "accepted" ? 1n : 0n]]),
        );
      }
    }
    for (const { id } of p.people) if (out.has(id)) decisions.push(out.get(id));
  }
  const balances = p.resources.map((r) => {
    const h = held.get(r.id) ?? 0n,
      left = balance.get(r.id);
    return {
      resource: r.id,
      awarded: String(B(r.capacity) - left),
      held: String(h),
      unused: String(left - h),
    };
  });
  return {
    receipt: { janus: V, planHash: sha(canon(p)), decisions, balances, log },
    spent,
  };
}

function policy(args, files = false) {
  const arity = new Map([
    ["run", 2],
    ["verify", 3],
    ["explain", 3],
    ["compare", 3],
    ["extend", 3],
  ]);
  ensure(Array.isArray(args) && args.length === arity.get(args[0]), "E_USAGE");
  const [cmd, p, q] = files
    ? args.map((x, i) =>
        i === 0 || (i === 2 && args[0] === "explain") ? x : decode(read(x)),
      )
    : args;
  if (cmd === "explain") id(q);
  const { receipt: r, spent } = execute(p);
  if (cmd === "run") return r;
  if (cmd === "verify")
    return { status: equal(q, r) ? "matched" : "disagreement" };
  if (cmd === "explain") {
    ensure(
      p.people.some((x) => x.id === q),
      "E_REF",
    );
    const own = (x) => x.person === q,
      decisions = r.decisions.filter(own),
      log = r.log.filter(own);
    const context = decisions.map((d) => {
      const all = r.decisions.filter((x) => x.step === d.step);
      return {
        step: d.step,
        applicants: String(all.length),
        selected: String(all.filter((x) => x.awards.length).length),
        ahead:
          p.steps[0].op === "queue"
            ? "0"
            : String(
                all.filter((x) => +x.rank > 0 && +x.rank < +d.rank).length,
              ),
      };
    });
    return { planHash: r.planHash, person: q, decisions, log, context };
  }
  const after = execute(q);
  if (cmd === "extend") {
    const a = p.steps[0],
      b = q.steps[0];
    ensure(
      a.op === "queue" &&
        b.op === "queue" &&
        B(a.until) < B(b.until) &&
        equal(p, {
          ...q,
          steps: [
            {
              ...b,
              until: a.until,
              events: b.events.slice(0, a.events.length),
            },
          ],
        }) &&
        b.events.slice(a.events.length).every((x) => B(x.at) > B(a.until)),
      "E_PREFIX",
    );
    return after.receipt;
  }
  const scope = (t) =>
    new Map(t.resources.map((x) => [x.id, [x.kind, x.precision]]));
  ensure(
    p.id === q.id && p.round === q.round && equal(scope(p), scope(q)),
    "E_SCOPE",
  );
  const changes = [];
  for (const k of new Set([...spent.keys(), ...after.spent.keys()])) {
    const before = String(spent.get(k) ?? 0n),
      v = String(after.spent.get(k) ?? 0n);
    const [person, resource] = k.split("/");
    if (before !== v) changes.push({ person, resource, before, after: v });
  }
  changes.sort(
    (a, b) => cmp(a.person, b.person) || cmp(a.resource, b.resource),
  );
  return { beforeHash: r.planHash, afterHash: after.receipt.planHash, changes };
}
function respond(input, files = false) {
  try {
    return policy(files ? input : decode(input), files);
  } catch (e) {
    if (e instanceof Rejection) return { error: e.message };
    throw e;
  }
}
module.exports = { policy, respond };
if (require.main === module) {
  const a = process.argv.slice(2);
  if (a.length === 1 && a[0] === "batch") batch(respond);
  else {
    const r = respond(a, true);
    console.log(JSON.stringify(r));
    if (r.error || r.status === "disagreement") process.exitCode = 1;
  }
}
