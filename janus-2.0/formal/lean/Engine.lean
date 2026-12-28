import Selection
import Ledger

namespace Janus
open Lean

def standings (ts : Tables) (s : J) (a : Addr) : Int := Id.run do
  let mut wins := 0
  let mut entries := 0
  let mut losses := 0
  for k in names s "records" do
    let t := tab ts k
    if t.entrants.contains a then
      entries := entries + 1
      if t.members.contains a then
        wins := wins + 1
        losses := 0
      else losses := losses + 1
  return if text s "metric" == "wins" then wins else
    if text s "metric" == "entries" then entries else losses

def precedes (s : J) (ts : Tables) (v w : Addr) : Bool := Id.run do
  for rule in rows s "by" do
    let key := text rule "input"
    let x := value ts key v
    let y := value ts key w
    if x != y then return if text rule "direction" == "desc" then x > y else x < y
  let x := text (field s "ties") v
  let y := text (field s "ties") w
  return x < y || (x == y && v ≤ w)

structure Machine (u c : Nat) where
  tables : Tables
  batches : List Batch
  valid : Accepted u c batches
  pairings : List J

def put {u c} (m : Machine u c) (key : String) (ns : Names) (vs : Values := []) :=
  {m with tables := {key, members := ns, values := vs} :: m.tables}

def numeric {u c} (m : Machine u c) (key : String) (vs : Values) : Run (Machine u c) := do
  ensure (vs.all fun r => r.2.natAbs ≤ maxUint) "E_OVERFLOW"
  return put m key (vs.map Prod.fst) vs

def settle {u c} (m : Machine u c) (b : Batch) : Run (Machine u c) :=
  match h : post u c m.batches b with
  | .error e => .error e
  | .ok bs =>
    let next : Machine u c := ⟨m.tables,bs,.step m.valid h,m.pairings⟩
    .ok (put next b.name ((b.rows.filter (·.2 > 0)).map Prod.fst))

def quantity (s : J) (n remaining : Nat) :=
  if has s "remaining" then min remaining n
  else if has s "count" then min n (num s "count") else n * num s "bps" / 10000

def fill {u c} (m : Machine u c) (s : J) : Run (Machine u c) := do
  let seats : Seats := (rows s "groups").flatMap fun g =>
    let k := text g "input"
    let ns := (tab m.tables k).members
    List.replicate (min ns.length (num g "seats")) (k,ns)
  let some result := certified seats | throw "matching certificate failed"
  let pairs := result.rows.map fun (i,a) =>
    Json.mkObj [("group", .str (seats[i]?.getD ("",[])).1),("recipient",.str a)]
  let key := text s "id"
  let report := Json.mkObj [("id",.str key),("rows",toJson pairs)]
  return put {m with pairings := m.pairings ++ [report]} key (result.rows.map Prod.snd)

def step {u c} (ceiling : Bool) (m : Machine u c) (s : J) : Run (Machine u c) := do
  let op := text s "op"
  let key := text s "id"
  let ts := m.tables
  let source := tab ts (text s "from")
  let ns := source.members
  let sources := (names s "sources").map (tab ts)
  let earlierRows := flatten m.batches
  let remaining := u - total earlierRows
  let room := fun a => c - balance a earlierRows
  let cap := num s "cap"
  let ws := ns.map fun a =>
    (a, if has s "weights" then value ts (text s "weights") a else (1 : Int))
  let refs := ["weights","input","quantities"].filterMap fun k =>
    if has s k then some (text s k) else none
  for id in refs ++ (rows s "by").map (text · "input") do
    ensure (ns.all fun a => (lookup ts id a).isSome) "E_MISSING"
  let weights := ws.map fun (v,w) => (v,w.toNat)
  if op == "draw" || op == "split" then
    ensure (ws.all (·.2 > 0)) "E_WEIGHT"
    ensure (total weights ≤ maxUint) "E_OVERFLOW"
  match op with
  | "measure" => numeric m key (measure s source)
  | "calc" => numeric m key (← calculate ts s ns)
  | "time" => numeric m key (← history s (tab ts (text s "history")))
  | "participation" => numeric m key (ns.map fun v => (v,standings ts s v))
  | "match" => fill m s
  | "account" =>
    let metric := text s "metric"
    numeric m key (ns.map fun a =>
      let n := if metric == "remaining" then remaining else
        if metric == "room" then room a else balance a earlierRows
      (a,Int.ofNat n))
  | "portfolio" | "breadth" =>
    let people := byAddr (unique (sources.flatMap Table.members))
    let scale := (sources.map Table.scale).max?.getD 0
    numeric m key (people.map fun a =>
      let n := if op == "breadth" then Int.ofNat (sources.countP (·.members.contains a))
        else sources.foldl (fun t r => t + value ts r.key a * (10 : Int)^(scale-r.scale)) 0
      (a,n))
  | "union" => pure (put m key (unique (sources.flatMap Table.members)))
  | "intersect" =>
    let first := (sources.headD default).members
    pure (put m key (first.filter fun a => sources.all (·.members.contains a)))
  | "exclude" =>
    let remove := (names s "remove").flatMap fun k => (tab ts k).members
    pure (put m key (ns.filter (!remove.contains ·)))
  | "filter" =>
    pure (put m key (ns.filter fun v =>
      let n := value ts (text s "input") v
      signed s "min" ≤ n && n ≤ signed s "max" (Int.ofNat maxUint)))
  | "rank" => pure (put m key (ns.mergeSort (precedes s ts)))
  | "take" => pure (put m key (ns.take (quantity s ns.length remaining)))
  | "draw" =>
    let stream := (names s "samples").map (fun x => x.toNat?.getD 0)
    let k := quantity s ns.length remaining
    let some selected := draw stream k (weights.mergeSort fun a b => a.1 ≤ b.1)
      | throw "more samples required"
    pure (put m key selected)
  | "grant" =>
    let amounts := ns.map fun a =>
      (a, if has s "amount" then signed s "amount" else value ts (text s "quantities") a)
    ensure (amounts.all (·.2 ≥ 0)) "E_DOMAIN"
    let exactRows := amounts.map (fun (a,n) => (a,n.toNat))
    let result := if yes s "rounds" then
        rounds (exactRows.map fun r => (r.1,min r.2 (room r.1))) (min cap remaining)
      else exactRows
    settle m ⟨key,text s "phase",cap,result⟩
  | "split" =>
    let counts := if ceiling then constrained cap room weights else split cap weights
    let ordered := ns.map fun a => (a,balance a counts)
    settle m ⟨key,text s "phase",cap,ordered⟩
  | _ => throw "unknown operation"

def evaluate (j : J) (u c : Nat) : Run (Machine u c) :=
  let start : Machine u c := ⟨(rows j "tables").map initial,[],.empty,[]⟩
  (rows j "steps").foldlM (step (has j "perRecipient")) start

theorem evaluation_safe {u c} (m : Machine u c) : Safe u c m.batches :=
  accepted_safe m.valid

theorem ledger_budget {u c} (m : Machine u c) :
    total ((ledger m.batches).map Prod.snd) ≤ u := by
  rw [ledger_total]
  exact (evaluation_safe m).budgetOk

theorem ledger_ceiling {u c} (m : Machine u c) (a : Addr) :
    balance a ((ledger m.batches).map Prod.snd) ≤ c := by
  rw [ledger_balance]
  exact (evaluation_safe m).limitOk a

def allocations (bs : List Batch) : List J :=
  (ledger bs).map fun (phase,a,n) =>
    Json.mkObj [("recipient",.str a),("phase",.str phase),("amount",.str (toString n))]

def execute (j : J) : Run J := do
  let m ← evaluate j (num j "budget" maxUint) (num j "perRecipient" maxUint)
  let grants := m.batches.reverse.map fun b =>
    Json.mkObj [("id",.str b.name),("awarded",.str (toString (total b.rows))),
      ("unused",.str (toString (b.cap - total b.rows)))]
  let payouts := allocations m.batches
  let winners := byAddr (unique (payouts.map (text · "recipient")))
  let mut fields := [("janus",field j "janus"),("chain",field j "chain"),
    ("planHash",field j "planHash"),("allocations",toJson payouts),("grants",toJson grants)]
  if !m.pairings.isEmpty then fields := ("matches",toJson m.pairings) :: fields
  if has j "delivery" then
    let routes := rows j "delivery"
    let mut delivered : List J := []
    for a in winners do
      let some d := routes.find? (text · "subject" == a) | throw "E_DELIVERY"
      delivered := d :: delivered
    fields := ("deliveries",toJson delivered.reverse) :: fields
  if has j "decision" then
    let d := field j "decision"
    let mut decision := [("at",field d "at"),("index",field d "index")]
    if has d "population" then
      let ns := byAddr (tab m.tables (text d "population")).members
      ensure (winners.all (ns.contains ·)) "E_RECORD"
      decision := ("entered",toJson ns) :: decision
    fields := ("decision",Json.mkObj decision) :: fields
  return Json.mkObj fields

theorem deterministic {j a b} (ha : execute j = .ok a) (hb : execute j = .ok b) :
    a = b := by rw [ha] at hb; exact Except.ok.inj hb

end Janus
