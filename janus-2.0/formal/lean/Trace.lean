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
theorem step_trace {u c} {m n : Machine u c} {s ceiling}
    (ok : step ceiling m s = .ok n) :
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
    simp [awardKey, batchKey, *]

theorem fold_trace {u c} {m n : Machine u c} {ss : List J} {ceiling}
    (ok : ss.foldlM (step ceiling) m = .ok n) :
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
    have t := congrArg List.reverse (step_trace h1)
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

end Janus
