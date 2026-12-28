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

-- A legal payment passes both the batch check and the new membership check.
theorem payment_settles {u c expected} (m : Machine u c) (s : J) (p : Payment expected)
    (width : u ≤ maxUint)
    (cap : expected ≤ num s "cap")
    (funded : expected ≤ u - total (flatten m.batches))
    (nd : (p.rows.map Prod.fst).Nodup)
    (fits : ∀ a, balance a p.rows ≤ c - balance a (flatten m.batches)) :
    ∃ next, pay m s p = .ok next := by
  have safe := accepted_safe m.valid
  have avail := safe.budgetOk
  have spend : total (p.rows ++ flatten m.batches) ≤ u := by
    rw [total_append,p.exactCost]; omega
  have limits : ¬p.rows.any (fun r => balance r.1 (p.rows ++ flatten m.batches) > c) := by
    intro bad
    obtain ⟨r,_,high⟩ := List.any_eq_true.mp bad
    have := of_decide_eq_true high
    rw [balance_append] at this
    have := safe.limitOk r.1
    have := fits r.1
    omega
  have cost : total p.rows ≤ num s "cap" := by rw [p.exactCost]; exact cap
  have ok : post u c m.batches ⟨text s "id",text s "phase",num s "cap",p.rows⟩ =
      .ok (⟨text s "id",text s "phase",num s "cap",p.rows⟩ :: m.batches) := by
    simp only [post,if_neg (Nat.not_lt_of_ge (Nat.le_trans spend width)),
      if_neg (Nat.not_lt_of_ge cost),
      if_neg (Nat.not_lt_of_ge spend),if_neg limits]
  unfold pay settle
  split
  next h => rw [ok] at h; contradiction
  next =>
    unfold put
    split
    · exact ⟨_, rfl⟩
    next h => exact False.elim (h (nd.sublist (List.filter_sublist.map _)))

-- Rounds cap each request at its remaining room and the batch at available funds.
theorem rounds_settle {u c} (m : Machine u c) (s : J) (xs : List Row)
    (width : u ≤ maxUint) (bound : c ≤ maxUint) (nd : (xs.map Prod.fst).Nodup) :
    let room := fun a => c - balance a (flatten m.batches)
    let cap := min (num s "cap") (u - total (flatten m.batches))
    ∃ next, pay m s (roundPayment cap room xs
      (fun _ => Nat.le_trans (Nat.sub_le _ _) bound)) = .ok next := by
  intro room cap
  have fits : ∀ r ∈ demands room xs, r.2 ≤ room r.1 := by
    intro r hr
    obtain ⟨y,_,rfl⟩ := List.mem_map.mp hr
    exact Nat.min_le_right _ _
  obtain ⟨names,limited⟩ := fair_room (rounds_fair _ cap) fits
  have distinct : ((rounds (demands room xs) cap).map Prod.fst).Nodup := by
    rw [names]
    simpa [demands,Function.comp_def] using nd
  exact payment_settles _ _ _ width
    (Nat.le_trans (Nat.min_le_left _ _) (Nat.min_le_left _ _))
    (Nat.le_trans (Nat.min_le_left _ _) (Nat.min_le_right _ _))
    distinct (room_bound distinct limited)

-- The capped split need only fund the smaller of the cap and available room.
theorem capped_split_settles {u c} (m : Machine u c) (s : J) (xs : List Row)
    (width : u ≤ maxUint) (nd : (xs.map Prod.fst).Nodup) (pos : ∀ r ∈ xs, 0 < r.2)
    (funded : min (num s "cap") (total (seatsLeft
      (fun a => c - balance a (flatten m.batches)) xs)) ≤ u - total (flatten m.batches)) :
    ∃ next, pay m s (splitPayment true (num s "cap")
      (fun a => c - balance a (flatten m.batches)) xs nd pos) = .ok next := by
  let room := fun a => c - balance a (flatten m.batches)
  apply payment_settles _ _ _ width (Nat.min_le_left _ _) funded
  · simpa [splitPayment,sums,Function.comp_def] using nd
  · intro a
    change balance a (sums (xs.map Prod.fst) (constrained (num s "cap") room xs)) ≤ room a
    rw [sums_balance _ _ _ nd]
    split
    · exact room_bound (redistribution_distinct _ _ _ _ nd) (redistribute_bound _ _ _ _) a
    · exact Nat.zero_le _

theorem balance_le_total (a : Addr) (xs : List Row) : balance a xs ≤ total xs := by
  induction xs with
  | nil => exact Nat.le_refl _
  | cons r rs ih => simp only [balance,total]; split <;> omega

-- Without a personal ceiling, a funded batch cannot overflow any recipient:
-- each personal balance is bounded by the entire ledger.
theorem uncapped_split_settles {u} (m : Machine u maxUint) (s : J) (xs : List Row)
    (width : u ≤ maxUint) (nd : (xs.map Prod.fst).Nodup) (pos : ∀ r ∈ xs, 0 < r.2)
    (funded : (if xs.isEmpty then 0 else num s "cap") ≤ u - total (flatten m.batches)) :
    ∃ next, pay m s (splitPayment false (num s "cap")
      (fun a => maxUint - balance a (flatten m.batches)) xs nd pos) = .ok next := by
  let p := splitPayment false (num s "cap")
      (fun a => maxUint - balance a (flatten m.batches)) xs nd pos
  refine payment_settles _ _ p width ?_ funded ?_ ?_
  · simp only [target,Bool.false_eq_true,if_false]
    split <;> omega
  · simpa [p,splitPayment,sums,Function.comp_def] using nd
  · intro a
    have cost := p.exactCost
    simp only [target,Bool.false_eq_true,if_false] at cost
    have prior := balance_le_total a (flatten m.batches)
    have now := balance_le_total a p.rows
    omega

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

/-- Check the actual batch against the pre-step table. The cap is mandatory. -/
def conforms {u c} (m : Machine u c) (s : J) (b : Batch) : Bool :=
  let ns := (tab m.tables (text s "from")).members
  (text s "cap" == toString b.cap) && decide (b.cap ≤ maxUint) &&
    b.rows.all (fun r => ns.contains r.1)

def accepts {u c} (m n : Machine u c) (s : J) : Bool :=
  if text s "op" == "grant" || text s "op" == "split" then
    match n.batches with
    | [] => false
    | b :: _ => conforms m s b
  else true

def checkedStep {u c} (ceiling : Bool) (m : Machine u c) (s : J) : Run (Machine u c) := do
  let n ← step ceiling m s
  if accepts m n s then return n else throw "invalid award"

def evaluate (j : J) (u c : Nat) : Run (Machine u c) :=
  let ts := (rows j "tables").map initial
  if distinct : ∀ t ∈ ts, t.members.Nodup then
    let start : Machine u c := ⟨ts,[],.empty,[],distinct⟩
    (rows j "steps").foldlM (checkedStep (has j "perRecipient")) start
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

def allocationRow (row : String × Addr × Nat) : J :=
  Json.mkObj [("recipient",.str row.2.1),("phase",.str row.1),("amount",.str (toString row.2.2))]

def allocations (bs : List Batch) : List J := (ledger bs).map allocationRow

def grantRow (b : Batch) : J :=
  Json.mkObj [("id",.str b.name),("awarded",.str (toString (total b.rows))),
    ("unused",.str (toString (b.cap - total b.rows)))]

def grants (bs : List Batch) : List J := bs.reverse.map grantRow

/-- Limits are optional. A supplied but unreadable limit is never an omitted one. -/
structure Limits where
  budget : Fin (maxUint + 1)
  ceiling : Fin (maxUint + 1)

def limitField (j : J) (key : String) : Run (Fin (maxUint + 1)) := do
  if !has j key then return ⟨maxUint, Nat.lt_succ_self _⟩
  let s := text j key
  let some n := s.toNat? | throw "E_SCHEMA"
  if h : n < maxUint + 1 then
    if toString n == s then return ⟨n, h⟩
  throw "E_SCHEMA"

def readLimits (j : J) : Run Limits := do
  return ⟨← limitField j "budget", ← limitField j "perRecipient"⟩

theorem limit_malformed {j : J} {k : String} (present : has j k = true)
    (bad : (text j k).toNat? = none) :
    limitField j k = .error "E_SCHEMA" := by
  simp [limitField, present, bad]
  <;> rfl

theorem limit_omitted {j : J} {k : String} (absent : has j k = false) :
    limitField j k = .ok ⟨maxUint, Nat.lt_succ_self _⟩ := by
  simp [limitField, absent]
  <;> rfl

theorem limit_success {j : J} {k : String} {v : Fin (maxUint + 1)}
    (present : has j k = true) (ok : limitField j k = .ok v) :
    (text j k).toNat? = some v.val ∧ toString v.val = text j k := by
  cases h : (text j k).toNat? with
  | none => rw [limit_malformed present h] at ok; contradiction
  | some n =>
    by_cases bound : n < maxUint + 1
    · by_cases same : toString n = text j k
      · have eq : limitField j k = .ok ⟨n, bound⟩ := by
          simp [limitField,present,h,bound,same]
          <;> rfl
        rw [eq] at ok
        cases ok
        exact ⟨rfl,same⟩
      · have err : limitField j k = .error "E_SCHEMA" := by
          simp [limitField,present,h,bound,same]
          <;> rfl
        rw [err] at ok
        contradiction
    · have err : limitField j k = .error "E_SCHEMA" := by
        simp [limitField,present,h,bound]
        <;> rfl
      rw [err] at ok
      contradiction

def selectRoutes (routes : List J) : Names → List J → Option (List J)
  | [], acc => some acc.reverse
  | a :: rest, acc =>
    match routes.find? (text · "subject" == a) with
    | none => none
    | some d => selectRoutes routes rest (d :: acc)

def winnerNames (bs : List Batch) :=
  byAddr (unique ((allocations bs).map (text · "recipient")))

def resultFields {u c} (j : J) (m : Machine u c) : Run (List (String × J)) := do
  let winners := winnerNames m.batches
  let base := [("janus",field j "janus"),("chain",field j "chain"),
    ("planHash",field j "planHash")]
  let common := if m.pairings.isEmpty then base else ("matches",toJson m.pairings) :: base
  let routes := if has j "delivery" then selectRoutes (rows j "delivery") winners [] else some []
  let some delivered := routes | throw "E_DELIVERY"
  let fields := if has j "delivery" then ("deliveries",toJson delivered) :: common else common
  if has j "decision" then
    let d := field j "decision"
    let time := [("at",field d "at"),("index",field d "index")]
    if has d "population" then
      let ns := byAddr (tab m.tables (text d "population")).members
      if winners.all (ns.contains ·) then
        return ("decision",Json.mkObj (("entered",toJson ns) :: time)) :: fields
      else throw "E_RECORD"
    return ("decision",Json.mkObj time) :: fields
  return fields

def serialize (bs : List Batch) (fields : List (String × J)) : J :=
  let obj := (Std.TreeMap.Raw.ofList fields (cmp := compare)).insert "grants" (toJson (grants bs))
  .obj (obj.insert "allocations" (toJson (allocations bs)))

theorem serialized_allocations (bs fields) :
    field (serialize bs fields) "allocations" = toJson (allocations bs) := by
  have lookup : (((Std.TreeMap.Raw.ofList fields (cmp := compare)).insert "grants"
      (toJson (grants bs))).insert "allocations" (toJson (allocations bs)))["allocations"]? = some (toJson (allocations bs)) := by
    rw [Std.TreeMap.Raw.getElem?_insert_self (Std.TreeMap.Raw.WF.insert Std.TreeMap.Raw.WF.ofList)]
  simp [field, serialize, Json.getObjValD, Json.getObjVal?, lookup]
  <;> rfl

theorem serialized_grants (bs fields) :
    field (serialize bs fields) "grants" = toJson (grants bs) := by
  have lookup : (((Std.TreeMap.Raw.ofList fields (cmp := compare)).insert "grants"
      (toJson (grants bs))).insert "allocations" (toJson (allocations bs)))["grants"]? = some (toJson (grants bs)) := by
    rw [Std.TreeMap.Raw.getElem?_insert (Std.TreeMap.Raw.WF.insert Std.TreeMap.Raw.WF.ofList),
      Std.TreeMap.Raw.getElem?_insert_self Std.TreeMap.Raw.WF.ofList]
    rfl
  simp [field, serialize, Json.getObjValD, Json.getObjVal?, lookup]
  <;> rfl

def execute (j : J) : Run J :=
  match readLimits j with
  | .error e => .error e
  | .ok l =>
    match evaluate j l.budget.val l.ceiling.val with
    | .error e => .error e
    | .ok m =>
      match resultFields j m with
      | .error e => .error e
      | .ok fields => .ok (serialize m.batches fields)

def readsAs (j : J) (key : String) (n : Nat) : Prop :=
  if has j key then text j key = toString n else n = maxUint

theorem limit_reads {j k v} (ok : limitField j k = .ok v) : readsAs j k v.val := by
  unfold readsAs
  cases present : has j k with
  | true => exact (limit_success present ok).2.symm
  | false =>
    rw [limit_omitted present] at ok
    cases ok
    rfl

theorem limits_read {j l} (ok : readLimits j = .ok l) :
    readsAs j "budget" l.budget.val ∧ readsAs j "perRecipient" l.ceiling.val := by
  cases b : limitField j "budget" <;> cases c : limitField j "perRecipient" <;>
    simp [readLimits, b, c, bind, Except.bind, pure, Except.pure] at ok
  subst l
  exact ⟨limit_reads b, limit_reads c⟩

/-- Successful execution exposes the bounded ledger in the returned JSON value. -/
theorem execute_bounds {j out} (ok : execute j = .ok out) :
    ∃ bs u c, field out "allocations" = toJson (allocations bs) ∧
      field out "grants" = toJson (grants bs) ∧ Safe u c bs ∧
      readsAs j "budget" u ∧ readsAs j "perRecipient" c ∧
      total ((ledger bs).map Prod.snd) ≤ u ∧
      ∀ a, balance a ((ledger bs).map Prod.snd) ≤ c := by
  unfold execute at ok
  split at ok
  · contradiction
  next l hl =>
    split at ok
    · contradiction
    next m _ =>
      split at ok
      · contradiction
      next fields _ =>
        cases ok
        exact ⟨m.batches, _, _, serialized_allocations _ _, serialized_grants _ _,
          evaluation_safe m, (limits_read hl).1,
          (limits_read hl).2, ledger_budget m, ledger_ceiling m⟩

theorem deterministic {j a b} (ha : execute j = .ok a) (hb : execute j = .ok b) :
    a = b := by rw [ha] at hb; exact Except.ok.inj hb

end Janus
