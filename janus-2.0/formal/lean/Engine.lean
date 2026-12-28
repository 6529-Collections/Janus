import Order
import Settlement

namespace Janus
open Lean

structure RecordStats where
  wins : Nat
  entries : Nat
  losses : Nat
  valid : wins + losses ≤ entries

def recordEvent (state : RecordStats) (entered won : Bool) : RecordStats :=
  if entered then
    if won then ⟨state.wins+1,state.entries+1,0,by have := state.valid; omega⟩
    else ⟨state.wins,state.entries+1,state.losses+1,by have := state.valid; omega⟩
  else state

def participation (ts : Tables) (rs : Names) (a : Addr) :=
  rs.foldl (fun state k =>
    let t := tab ts k
    recordEvent state (t.entrants.contains a) (t.members.contains a)) (⟨0,0,0,by decide⟩ : RecordStats)

theorem participation_bound (ts rs a) :
    let z := participation ts rs a
    z.wins + z.losses ≤ z.entries := (participation ts rs a).valid

theorem streak_reset (state) : (recordEvent state true true).losses = 0 := rfl
theorem absent_unchanged (state won) : recordEvent state false won = state := rfl

def standings (ts : Tables) (s : J) (a : Addr) : Int :=
  let z := participation ts (names s "records") a
  Int.ofNat (if text s "metric" == "wins" then z.wins else
    if text s "metric" == "entries" then z.entries else z.losses)

structure Machine (u c : Nat) where
  tables : Tables
  batches : List Batch
  valid : Accepted u c batches
  pairings : List J
  distinct : ∀ t ∈ tables, t.members.Nodup

theorem table_unique {u c} (m : Machine u c) (key : String) :
    (tab m.tables key).members.Nodup := by
  unfold tab
  cases h : m.tables.find? (·.key == key) with
  | none => exact List.nodup_nil
  | some t => exact m.distinct t (List.mem_of_find?_eq_some h)

def put {u c} (m : Machine u c) (key : String) (ns : Names) (vs : Values := []) :
    Run (Machine u c) :=
  if h : ns.Nodup then
    .ok {m with tables := {key, members := ns, values := vs} :: m.tables
                distinct := by
                  intro t ht
                  rcases List.mem_cons.mp ht with rfl|old
                  · exact h
                  · exact m.distinct t old}
  else .error "duplicate table member"

def numeric {u c} (m : Machine u c) (key : String) (vs : Values) : Run (Machine u c) := do
  ensure (vs.all fun r => r.2.natAbs ≤ maxUint) "E_OVERFLOW"
  put m key (vs.map Prod.fst) vs

def settle {u c} (m : Machine u c) (b : Batch) : Run (Machine u c) :=
  match h : post u c m.batches b with
  | .error e => .error e
  | .ok bs =>
    let next : Machine u c := ⟨m.tables,bs,.step m.valid h,m.pairings,m.distinct⟩
    put next b.name ((b.rows.filter (·.2 > 0)).map Prod.fst)

def pay {u c expected} (m : Machine u c) (s : J) (p : Payment expected) :=
  settle m ⟨text s "id",text s "phase",num s "cap",p.rows⟩

theorem paid_exact {u c expected} (m next : Machine u c) (s : J) (p : Payment expected)
    (success : pay m s p = .ok next) :
    total (flatten next.batches) = expected + total (flatten m.batches) := by
  unfold pay settle at success
  split at success
  · contradiction
  next bs h =>
    unfold put at success
    split at success
    · cases success
      unfold post at h
      simp only at h
      split at h <;> try contradiction
      split at h <;> try contradiction
      split at h <;> try contradiction
      split at h <;> try contradiction
      cases h
      change total (p.rows ++ flatten m.batches) = _
      rw [total_append,p.exactCost]
    · contradiction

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
  put {m with pairings := m.pairings ++ [report]} key (result.rows.map Prod.snd)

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
  | "union" => put m key (unique (sources.flatMap Table.members))
  | "intersect" =>
    let first := (sources.headD default).members
    put m key (first.filter fun a => sources.all (·.members.contains a))
  | "exclude" =>
    let remove := (names s "remove").flatMap fun k => (tab ts k).members
    put m key (ns.filter (!remove.contains ·))
  | "filter" => put m key (qualified s ts ns)
  | "rank" => put m key (ranked s ts ns)
  | "take" => put m key (ns.take (quantity s ns.length remaining))
  | "draw" =>
    let stream := (names s "samples").map (fun x => x.toNat?.getD 0)
    let k := quantity s ns.length remaining
    let some selected := draw stream k (weights.mergeSort fun a b => a.1 ≤ b.1)
      | throw "more samples required"
    put m key selected
  | "grant" =>
    let amounts := ns.map fun a =>
      (a, if has s "amount" then signed s "amount" else value ts (text s "quantities") a)
    ensure (amounts.all (·.2 ≥ 0)) "E_DOMAIN"
    let exactRows := amounts.map (fun (a,n) => (a,n.toNat))
    if yes s "rounds" then
      if bound : c ≤ maxUint then
        pay m s (roundPayment (min cap remaining) room exactRows
          (fun a => Nat.le_trans (Nat.sub_le _ _) bound))
      else throw "E_OVERFLOW"
    else settle m ⟨key,text s "phase",cap,exactRows⟩
  | "split" =>
    have nd : (weights.map Prod.fst).Nodup := by
      simpa [weights,ws,Function.comp_def] using table_unique m (text s "from")
    if pos : ∀ r ∈ weights, 0 < r.2 then
      pay m s (splitPayment ceiling cap room weights nd pos)
    else throw "E_WEIGHT"
  | _ => throw "unknown operation"

def evaluate (j : J) (u c : Nat) : Run (Machine u c) :=
  let ts := (rows j "tables").map initial
  if distinct : ∀ t ∈ ts, t.members.Nodup then
    let start : Machine u c := ⟨ts,[],.empty,[],distinct⟩
    (rows j "steps").foldlM (step (has j "perRecipient")) start
  else .error "duplicate initial member"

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
