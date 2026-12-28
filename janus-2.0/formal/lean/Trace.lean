import Engine

namespace Janus
open Lean

abbrev AwardKey := String × String × Nat

def batchKey (b : Batch) : AwardKey := (b.name, b.phase, b.cap)

def awardKey (s : J) : Option AwardKey :=
  if text s "op" == "grant" || text s "op" == "split" then
    some (text s "id", text s "phase", num s "cap")
  else none

theorem bound_ok {α β : Type} {x : Run α} {f : α → Run β} {v : β}
    (ok : (x >>= f) = .ok v) : ∃ a, x = .ok a ∧ f a = .ok v := by
  cases x with
  | error => contradiction
  | ok a => exact ⟨a, rfl, ok⟩

theorem put_batches {u c} {m n : Machine u c} {k xs vs}
    (ok : put m k xs vs = .ok n) : n.batches = m.batches := by
  unfold put at ok
  split at ok
  · cases ok; rfl
  · contradiction

theorem numeric_batches {u c} {m n : Machine u c} {k vs}
    (ok : numeric m k vs = .ok n) : n.batches = m.batches := by
  unfold numeric at ok
  obtain ⟨_, _, h⟩ := bound_ok ok
  exact put_batches h

theorem fill_batches {u c} {m n : Machine u c} {s}
    (ok : fill m s = .ok n) : n.batches = m.batches := by
  unfold fill at ok
  simp only at ok
  split at ok
  · have e := put_batches ok; exact e
  · contradiction

theorem settle_batches {u c} {m n : Machine u c} {b}
    (ok : settle m b = .ok n) : n.batches = b :: m.batches := by
  unfold settle at ok
  split at ok
  · contradiction
  next bs h =>
    have step := put_batches ok
    unfold post at h
    simp only at h
    split at h <;> try contradiction
    split at h <;> try contradiction
    split at h <;> try contradiction
    split at h <;> try contradiction
    cases h
    exact step

set_option maxHeartbeats 1200000 in
theorem step_effect {u c} {m n : Machine u c} {s ceiling}
    (ok : step ceiling m s = .ok n) :
    (n.batches = m.batches ∨ ∃ b, n.batches = b :: m.batches) ∧
    n.batches.map batchKey = (awardKey s).toList ++ m.batches.map batchKey := by
  unfold step at ok
  simp only at ok
  obtain ⟨_, _, h⟩ := bound_ok ok
  split at h
  all_goals clear ok
  all_goals try
    obtain ⟨_, _, h⟩ := bound_ok h
    obtain ⟨_, _, h⟩ := bound_ok h
  all_goals split at h <;> try contradiction
  all_goals try simp only at h
  all_goals try obtain ⟨_, _, h⟩ := bound_ok h
  all_goals try
    first | have eq := put_batches h | have eq := numeric_batches h | have eq := fill_batches h
    rw [eq]
    simp [awardKey, *]
  all_goals try (exfalso; solve | simp_all)
  all_goals try obtain ⟨_, _, h⟩ := bound_ok h
  all_goals try simp only at h
  all_goals repeat' first | contradiction | split at h
  all_goals try unfold pay at h
  all_goals
    first | have eq := put_batches h | have eq := numeric_batches h | have eq := settle_batches h
    rw [eq]
    constructor
    · first | exact Or.inl rfl | exact Or.inr ⟨_, rfl⟩
    · simp [awardKey, batchKey, *]

theorem step_trace {u c} {m n : Machine u c} {s ceiling}
    (ok : step ceiling m s = .ok n) :
    n.batches.map batchKey = (awardKey s).toList ++ m.batches.map batchKey := (step_effect ok).2

def requested {u c} (m : Machine u c) (s : J) :=
  (tab m.tables (text s "from")).members.map fun a =>
    (a, (if has s "amount" then signed s "amount"
         else value m.tables (text s "quantities") a).toNat)

set_option maxHeartbeats 1200000 in
theorem grant_exact {u c} {m n : Machine u c} {s ceiling}
    (ok : step ceiling m s = .ok n) (grant : text s "op" = "grant")
    (exactGrant : yes s "rounds" = false) :
    n.batches = ⟨text s "id", text s "phase", num s "cap", requested m s⟩ :: m.batches := by
  unfold step at ok
  simp only [grant, exactGrant] at ok
  obtain ⟨_, _, h⟩ := bound_ok ok
  simp at h
  obtain ⟨_, _, h⟩ := bound_ok h
  exact settle_batches h

def Eligible {u c} (m n : Machine u c) (s : J) : Prop :=
  (text s "op" = "grant" ∨ text s "op" = "split") →
  ∃ b, n.batches = b :: m.batches ∧ text s "cap" = toString b.cap ∧ b.cap ≤ maxUint ∧
    (∀ r ∈ b.rows, r.1 ∈ (tab m.tables (text s "from")).members) ∧
    (text s "op" = "grant" → yes s "rounds" = false → b.rows = requested m s)

theorem checked_valid {u c} {m n : Machine u c} {s ceiling}
    (ok : checkedStep ceiling m s = .ok n) :
    step ceiling m s = .ok n ∧ Eligible m n s := by
  unfold checkedStep at ok
  obtain ⟨next, raw, h⟩ := bound_ok ok
  split at h
  case isFalse => contradiction
  rename_i guardOk
  change Except.ok next = (Except.ok n : Run _) at h
  cases h
  unfold accepts at guardOk
  refine ⟨raw, ?_⟩
  intro award
  have test : (text s "op" == "grant" || text s "op" == "split") = true := by simpa using award
  simp only [test, if_true] at guardOk
  cases hs : n.batches with
  | nil => rw [hs] at guardOk; contradiction
  | cons b tail =>
    rw [hs] at guardOk
    have valid : conforms m s b = true := guardOk
    simp [conforms, and_assoc] at valid
    have prior : tail = m.batches := by
      rcases (step_effect raw).1 with unchanged | ⟨_, appended⟩
      · have key := step_trace raw
        rw [unchanged] at key
        have len := congrArg List.length key
        rcases award with grant | splitOp
        · simp [awardKey, grant] at len
        · simp [awardKey, splitOp] at len
      · rw [hs] at appended
        exact (List.cons.inj appended).2
    refine ⟨b, by rw [prior], valid.1, valid.2.1, ?_, ?_⟩
    · rintro ⟨a, x⟩ mem
      exact valid.2.2 a x mem
    intro op rounds
    have eq := grant_exact raw op rounds
    rw [hs] at eq
    exact congrArg Batch.rows (List.cons.inj eq).1

theorem fold_trace {u c} {m n : Machine u c} {ss : List J} {ceiling}
    (ok : ss.foldlM (checkedStep ceiling) m = .ok n) :
    n.batches.reverse.map batchKey =
      m.batches.reverse.map batchKey ++ ss.filterMap awardKey := by
  induction ss generalizing m with
  | nil =>
    change Except.ok m = (Except.ok n : Run _) at ok
    cases ok
    simp
  | cons s ss ih =>
    rw [List.foldlM_cons] at ok
    obtain ⟨mid, h1, h2⟩ := bound_ok ok
    rw [ih h2]
    have t := congrArg List.reverse (step_trace (checked_valid h1).1)
    rw [List.reverse_append, ← List.map_reverse, ← List.map_reverse] at t
    rw [t]
    cases hx : awardKey s <;> simp [hx]

theorem evaluation_trace {j u c} {m : Machine u c} (ok : evaluate j u c = .ok m) :
    m.batches.reverse.map batchKey = (rows j "steps").filterMap awardKey := by
  unfold evaluate at ok
  simp only at ok
  split at ok
  · exact fold_trace ok
  · contradiction

theorem execute_trace {j out} (ok : execute j = .ok out) :
    ∃ bs u c, field out "allocations" = toJson (allocations bs) ∧
      field out "grants" = toJson (grants bs) ∧ Safe u c bs ∧
      bs.reverse.map batchKey = (rows j "steps").filterMap awardKey ∧
      readsAs j "budget" u ∧ readsAs j "perRecipient" c ∧
      total ((ledger bs).map Prod.snd) ≤ u ∧
      ∀ a, balance a ((ledger bs).map Prod.snd) ≤ c := by
  unfold execute at ok
  split at ok
  · contradiction
  next l hl =>
    split at ok
    · contradiction
    next m hm =>
      split at ok
      · contradiction
      next fields _ =>
        cases ok
        exact ⟨m.batches, _, _, serialized_allocations _ _, serialized_grants _ _,
          evaluation_safe m, evaluation_trace hm, (limits_read hl).1,
          (limits_read hl).2, ledger_budget m, ledger_ceiling m⟩

inductive EligiblePath {u c} (ceiling : Bool) : Machine u c → List J → Machine u c → Prop where
  | nil (m) : EligiblePath ceiling m [] m
  | cons {m n last s ss} : step ceiling m s = .ok n → Eligible m n s →
    EligiblePath ceiling n ss last → EligiblePath ceiling m (s :: ss) last

theorem eligible_fold {u c} {m n : Machine u c} {ss : List J} {ceiling}
    (ok : ss.foldlM (checkedStep ceiling) m = .ok n) : EligiblePath ceiling m ss n := by
  induction ss generalizing m with
  | nil =>
    change Except.ok m = (Except.ok n : Run _) at ok
    cases ok
    exact .nil _
  | cons s ss ih =>
    rw [List.foldlM_cons] at ok
    obtain ⟨mid, checked, rest⟩ := bound_ok ok
    exact .cons (checked_valid checked).1 (checked_valid checked).2 (ih rest)

theorem execute_eligible {j out} (ok : execute j = .ok out) :
    ∃ u c, ∃ start last : Machine u c,
      readsAs j "budget" u ∧ readsAs j "perRecipient" c ∧
      start.tables = (rows j "tables").map initial ∧ start.batches = [] ∧
      EligiblePath (has j "perRecipient") start (rows j "steps") last ∧
      field out "allocations" = toJson (allocations last.batches) ∧
      field out "grants" = toJson (grants last.batches) := by
  unfold execute at ok
  split at ok
  · contradiction
  next l hl =>
    split at ok
    · contradiction
    next m hm =>
      split at ok
      · contradiction
      next fields _ =>
        cases ok
        unfold evaluate at hm
        simp only at hm
        split at hm
        · have path := eligible_fold hm
          exact ⟨_, _, _, m, (limits_read hl).1, (limits_read hl).2, rfl, rfl, path, serialized_allocations _ _, serialized_grants _ _⟩
        · contradiction

end Janus
