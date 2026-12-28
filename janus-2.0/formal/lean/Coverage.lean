import Output

namespace Janus
open Lean

theorem route_subjects (rs : List J) (xs : Names) (acc out : List J)
    (ok : selectRoutes rs xs acc = some out) :
    out.map (text · "subject") = (acc.reverse.map (text · "subject")) ++ xs := by
  induction xs generalizing acc with
  | nil => simp [selectRoutes] at ok; subst out; simp
  | cons a xs ih =>
    simp only [selectRoutes] at ok
    split at ok
    · contradiction
    next d hd =>
      have found := List.find?_some hd
      have eq : text d "subject" = a := beq_iff_eq.mp found
      simpa [eq] using ih (d :: acc) ok

theorem route_origin (rs : List J) (xs : Names) (acc out : List J)
    (ok : selectRoutes rs xs acc = some out)
    (prior : ∀ r ∈ acc, r ∈ rs) : ∀ r ∈ out, r ∈ rs := by
  induction xs generalizing acc with
  | nil => simp [selectRoutes] at ok; subst out; simpa using prior
  | cons a xs ih =>
    simp only [selectRoutes] at ok
    split at ok
    · contradiction
    next d hd =>
      apply ih (d :: acc) ok
      intro r hr
      rcases List.mem_cons.mp hr with h | h
      · subst r; exact List.mem_of_find?_eq_some hd
      · exact prior r h

theorem names_json (xs : Names) :
    (items (toJson xs)).map str = xs := by
  change (xs.toArray.map (fun x => Json.str x)).toList.map str = xs
  rw [Array.toList_map, List.toList_toArray, List.map_map]
  exact List.map_id xs

def Covered (j out : J) : Prop :=
  (has j "delivery" = true →
    (rows out "deliveries").map (text · "subject") =
      byAddr (unique ((rows out "allocations").map (text · "recipient"))) ∧
    ∀ r ∈ rows out "deliveries", r ∈ rows j "delivery") ∧
  (has j "decision" = true → has (field j "decision") "population" = true →
    ∀ r ∈ rows out "allocations", text r "recipient" ∈ names (field out "decision") "entered")

theorem winner_member {bs r} (hr : r ∈ allocations bs) :
    text r "recipient" ∈ winnerNames bs := by
  unfold winnerNames byAddr
  rw [(List.mergeSort_perm _ _).mem_iff, unique_mem]
  exact List.mem_map_of_mem hr

set_option maxHeartbeats 4000000 in
theorem fields_covered {u c} {j} {m : Machine u c} {fs}
    (ok : resultFields j m = .ok fs) : Covered j (serialize m.batches fs) := by
  unfold Covered
  have alloc : rows (serialize m.batches fs) "allocations" = allocations m.batches := by
    rw [rows, serialized_allocations, json_items]
  rw [alloc]
  unfold resultFields at ok
  cases hd : has j "delivery" <;> cases hj : has j "decision" <;>
    cases hp : has (field j "decision") "population" <;>
    simp [hd,hj,hp] at ok ⊢
  all_goals repeat' first | contradiction | split at ok
  all_goals try cases ok
  all_goals repeat' apply And.intro
  all_goals
    first
    | (intro r hr
       change text r "recipient" ∈ (items (toJson (byAddr (tab m.tables (text (field j "decision") "population")).members))).map str
       rw [names_json]
       exact (by assumption : ∀ a ∈ winnerNames m.batches, a ∈ byAddr
         (tab m.tables (text (field j "decision") "population")).members) _ (winner_member hr))
    | (expose_names
       have h := route_subjects (rows j "delivery") (winnerNames m.batches) [] delivered (by assumption)
       change (items (toJson delivered)).map (text · "subject") = winnerNames m.batches
       rw [json_items]
       simpa using h)
    | (expose_names
       change ∀ r ∈ items (toJson delivered), r ∈ rows j "delivery"
       rw [json_items]
       exact route_origin (rows j "delivery") (winnerNames m.batches) [] delivered
         (by assumption) (by simp))
theorem execute_covered {j out} (ok : execute j = .ok out) : Covered j out := by
  unfold execute at ok
  split at ok
  · contradiction
  split at ok
  · contradiction
  split at ok
  · contradiction
  next fields h =>
    cases ok
    exact fields_covered h

end Janus
