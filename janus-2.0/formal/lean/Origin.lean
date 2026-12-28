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

end Janus
