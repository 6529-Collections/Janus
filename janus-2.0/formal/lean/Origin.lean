import Trace

namespace Janus
open Lean

theorem finish_members (xs : List Row) (k extra : Nat) :
    (finish k extra xs).map Prod.fst = xs.map Prod.fst := by
  induction xs generalizing extra with
  | nil => simp [finish]
  | cons r xs ih =>
    rcases r with ⟨a,q⟩
    simp [finish, ih]

theorem round_members (cap room xs bound) :
    (roundPayment cap room xs bound).rows.map Prod.fst = xs.map Prod.fst := by
  simp [roundPayment, rounds, finish_members, demands, Function.comp_def]

theorem split_members (ceiling cap room ws nd pos) :
    (splitPayment ceiling cap room ws nd pos).rows.map Prod.fst = ws.map Prod.fst := by
  simp [splitPayment, sums, Function.comp_def]

/- Includes zero rows. This statement concerns the raw step before the guard. -/
set_option maxHeartbeats 1600000 in
theorem award_members {u c} {m n : Machine u c} {s ceiling}
    (ok : step ceiling m s = .ok n)
    (award : text s "op" = "grant" ∨ text s "op" = "split") :
    ∃ b, n.batches = b :: m.batches ∧ b.cap = num s "cap" ∧
      b.rows.map Prod.fst = (tab m.tables (text s "from")).members := by
  unfold step at ok
  rcases award with op | op
  all_goals
    simp only [op] at ok
    obtain ⟨_, _, h⟩ := bound_ok ok
    clear ok
    simp at h
    repeat' obtain ⟨_, _, h⟩ := bound_ok h
    repeat' first | contradiction | split at h
  all_goals try unfold pay at h
  all_goals
    have eq := settle_batches h
    refine ⟨_, eq, rfl, ?_⟩
    simp [round_members, split_members, Function.comp_def]

def ValidCap (s : J) : Prop :=
  text s "cap" = toString (num s "cap") ∧ num s "cap" ≤ maxUint

theorem guard_passes {u c} {m n : Machine u c} {s ceiling}
    (ok : step ceiling m s = .ok n)
    (valid : (text s "op" = "grant" ∨ text s "op" = "split") → ValidCap s) :
    accepts m n s = true := by
  unfold accepts
  split
  next h =>
    have award : text s "op" = "grant" ∨ text s "op" = "split" := by simpa using h
    obtain ⟨b, eq, cap, members⟩ := award_members ok award
    obtain ⟨spelling, bound⟩ := valid award
    rw [eq]
    simp only [conforms, cap, spelling, beq_self_eq_true, decide_eq_true bound,
      Bool.true_and, List.all_eq_true, List.contains_iff_mem]
    intro r hr
    rw [← members]
    exact List.mem_map_of_mem hr
  · rfl

theorem guard_transparent {u c} (m : Machine u c) (s : J) (ceiling : Bool)
    (valid : (text s "op" = "grant" ∨ text s "op" = "split") → ValidCap s) :
    checkedStep ceiling m s = step ceiling m s := by
  unfold checkedStep
  cases h : step ceiling m s with
  | error => rfl
  | ok n =>
    have passed := guard_passes h valid
    change (if accepts m n s then .ok n else .error "invalid award") = (Except.ok n : Run _)
    rw [if_pos passed]

theorem fold_transparent {u c} (m : Machine u c) (ss : List J) (ceiling : Bool)
    (valid : ∀ s ∈ ss, (text s "op" = "grant" ∨ text s "op" = "split") → ValidCap s) :
    ss.foldlM (checkedStep ceiling) m = ss.foldlM (step ceiling) m := by
  induction ss generalizing m with
  | nil => rfl
  | cons s ss ih =>
    rw [List.foldlM_cons, List.foldlM_cons, guard_transparent m s ceiling (valid s (by simp))]
    have rest : ∀ t ∈ ss, (text t "op" = "grant" ∨ text t "op" = "split") → ValidCap t :=
      fun t ht => valid t (List.mem_cons_of_mem s ht)
    cases h : step ceiling m s with
    | error => rfl
    | ok n => exact ih n rest

def sourceNames {u c} (m : Machine u c) (s : J) :=
  (tab m.tables (text s "from")).members

def stepWeights {u c} (m : Machine u c) (s : J) : List Row :=
  (sourceNames m s).map fun a =>
    (a, (if has s "weights" then value m.tables (text s "weights") a else (1 : Int)).toNat)

def headroom {u c} (m : Machine u c) (a : Addr) := c - balance a (flatten m.batches)

def available {u c} (m : Machine u c) := u - total (flatten m.batches)

def roundedRows {u c} (m : Machine u c) (s : J) :=
  rounds (demands (headroom m) (requested m s)) (min (num s "cap") (available m))

def dividedRows {u c} (ceiling : Bool) (m : Machine u c) (s : J) :=
  sums (sourceNames m s) (distribution ceiling (num s "cap") (headroom m) (stepWeights m s))

set_option maxHeartbeats 1800000 in
theorem grant_round_rows {u c} {m n : Machine u c} {s ceiling}
    (ok : step ceiling m s = .ok n)
    (op : text s "op" = "grant") (mode : yes s "rounds" = true) :
    n.batches = ⟨text s "id", text s "phase", num s "cap", roundedRows m s⟩ :: m.batches := by
  unfold step at ok
  simp only [op, mode] at ok
  obtain ⟨_, _, h⟩ := bound_ok ok
  simp at h
  repeat' obtain ⟨_, _, h⟩ := bound_ok h
  repeat' first | contradiction | split at h
  all_goals
    unfold pay at h
    have eq := settle_batches h
    simpa [roundedRows, roundPayment, requested, headroom, available, Function.comp_def] using eq

set_option maxHeartbeats 1800000 in
theorem split_rows {u c} {m n : Machine u c} {s ceiling}
    (ok : step ceiling m s = .ok n) (op : text s "op" = "split") :
    n.batches = ⟨text s "id", text s "phase", num s "cap", dividedRows ceiling m s⟩ :: m.batches := by
  unfold step at ok
  simp only [op] at ok
  obtain ⟨_, _, h⟩ := bound_ok ok
  simp at h
  repeat' obtain ⟨_, _, h⟩ := bound_ok h
  repeat' first | contradiction | split at h
  all_goals
    unfold pay at h
    have eq := settle_batches h
    simpa [dividedRows, splitPayment, sourceNames, headroom, stepWeights, Function.comp_def] using eq

def DrawResult {u c} (m n : Machine u c) (s : J) : Prop :=
  ∃ t, n.tables = t :: m.tables ∧ t.key = text s "id" ∧ t.members.Nodup ∧
    t.members ⊆ sourceNames m s ∧
    t.members.length = quantity s (sourceNames m s).length (available m) ∧
    draw ((names s "samples").map fun x => x.toNat?.getD 0)
      (quantity s (sourceNames m s).length (available m))
      ((stepWeights m s).mergeSort fun a b => a.1 ≤ b.1) = some t.members

theorem draw_rows_aux {u c} {m n : Machine u c} {s selected}
    (h : draw ((names s "samples").map fun x => x.toNat?.getD 0) (quantity s (sourceNames m s).length (available m))
         ((stepWeights m s).mergeSort fun a b => a.1 ≤ b.1) = some selected)
    (out : put m (text s "id") selected = .ok n) : DrawResult m n s := by
  obtain ⟨nd, sub, size⟩ := draw_valid h
  unfold put at out
  split at out
  · cases out
    refine ⟨_, rfl, rfl, nd, ?_, size, h⟩
    intro a ha
    have mem := sub ha
    rw [((List.mergeSort_perm _ _).map Prod.fst).mem_iff] at mem
    simpa [stepWeights, Function.comp_def] using mem
  · contradiction

set_option maxHeartbeats 1800000 in
theorem draw_rows {u c} {m n : Machine u c} {s ceiling}
    (ok : step ceiling m s = .ok n) (op : text s "op" = "draw") : DrawResult m n s := by
  unfold step at ok
  simp only [op] at ok
  obtain ⟨_, _, h⟩ := bound_ok ok
  simp at h
  repeat' obtain ⟨_, _, h⟩ := bound_ok h
  split at h
  all_goals try contradiction
  all_goals
    rename_i hs
    apply draw_rows_aux _ h
    simpa [stepWeights, sourceNames, available, Function.comp_def] using hs

theorem ordered_rounds {u c} (m : Machine u c) (s : J) :
    Fair (demands (headroom m) (requested m s)) (roundedRows m s) ∧
    ∃ k, Band k (demands (headroom m) (requested m s)) (roundedRows m s) :=
  ⟨rounds_fair _ _, rounds_band _ _⟩

theorem ordered_split {u c} (m : Machine u c) (s : J) :
    let ws := stepWeights m s
    let cap := num s "cap"
    let cmp := earlier cap (total ws)
    let ordered := ws.mergeSort cmp
    let base := floors cap (total ws) ordered
    let k := cap - total base
    ordered.Pairwise (fun a b => cmp a b = true) ∧
      dividedRows false m s = sums (sourceNames m s)
        (((base.take k).map fun r => (r.1,r.2+1)) ++ base.drop k) := by
  refine ⟨remainder_order _ _ _, ?_⟩
  unfold dividedRows distribution
  simp only [Bool.false_eq_true, if_false, split, bonus_prefix]

def seatsFor {u c} (m : Machine u c) (s : J) : Seats :=
  (rows s "groups").flatMap fun g =>
    let k := text g "input"
    let ns := (tab m.tables k).members
    List.replicate (min ns.length (num g "seats")) (k,ns)

def Matched {u c} (m n : Machine u c) (s : J) : Prop :=
  ∃ r : Optimum (seatsFor m s), certified (seatsFor m s) = some r ∧
    ∃ t, n.tables = t :: m.tables ∧ t.key = text s "id" ∧ t.members = r.rows.map Prod.snd

theorem match_rows {u c} {m n : Machine u c} {s ceiling}
    (ok : step ceiling m s = .ok n) (op : text s "op" = "match") : Matched m n s := by
  unfold step at ok
  simp only [op] at ok
  obtain ⟨_, _, h⟩ := bound_ok ok
  simp at h
  repeat' obtain ⟨_, _, h⟩ := bound_ok h
  unfold fill at h
  simp only at h
  split at h
  all_goals try contradiction
  all_goals
    rename_i eq
    refine ⟨_, eq, ?_⟩
    unfold put at h
    split at h
    · cases h
      exact ⟨_,rfl,rfl,rfl⟩
    · contradiction

/- Each relation describes the actual pre- and post-step states. Keep the
   serialized output tied to the same path, including intervening operations. -/
def ExactEffect {u c} (ceiling : Bool) (m n : Machine u c) (s : J) : Prop :=
  (text s "op" = "grant" →
    n.batches = ⟨text s "id", text s "phase", num s "cap",
      if yes s "rounds" then roundedRows m s else requested m s⟩ :: m.batches) ∧
  (text s "op" = "split" →
    n.batches = ⟨text s "id", text s "phase", num s "cap",
      dividedRows ceiling m s⟩ :: m.batches) ∧
  (text s "op" = "draw" → DrawResult m n s) ∧
  (text s "op" = "match" → Matched m n s)

theorem step_exact_effect {u c} {ceiling} {m n : Machine u c} {s}
    (ok : step ceiling m s = .ok n) : ExactEffect ceiling m n s := by
  refine ⟨fun op => ?_, split_rows ok, draw_rows ok, match_rows ok⟩
  cases h : yes s "rounds" with
  | true => exact grant_round_rows ok op h
  | false => exact grant_exact ok op h

inductive ExactPath {u c} (ceiling : Bool) : Machine u c → List J → Machine u c → Prop where
  | nil (m) : ExactPath ceiling m [] m
  | cons {m n last s ss} : step ceiling m s = .ok n → ExactEffect ceiling m n s →
      ExactPath ceiling n ss last → ExactPath ceiling m (s :: ss) last

theorem exact_effects {u c} {ceiling} {m n : Machine u c} {ss}
    (path : EligiblePath ceiling m ss n) : ExactPath ceiling m ss n := by
  induction path with
  | nil => exact .nil _
  | cons ok _ _ ih => exact .cons ok (step_exact_effect ok) ih

theorem execute_effects {j out} (ok : execute j = .ok out) :
    ∃ u c, ∃ start last : Machine u c,
      readsAs j "budget" u ∧ readsAs j "perRecipient" c ∧
      start.tables = (rows j "tables").map initial ∧ start.batches = [] ∧
      ExactPath (has j "perRecipient") start (rows j "steps") last ∧
      field out "allocations" = toJson (allocations last.batches) ∧
      field out "grants" = toJson (grants last.batches) := by
  obtain ⟨u,c,start,last,budget,ceiling,tables,empty,path,alloc,grant⟩ := execute_eligible ok
  exact ⟨u,c,start,last,budget,ceiling,tables,empty,exact_effects path,alloc,grant⟩

end Janus
