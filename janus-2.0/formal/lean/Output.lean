import Trace

namespace Janus
open Lean

/-- A decimal decoder for quantities emitted by the model. -/
def digitValue (ch : Char) : Option Nat :=
  if ch.isDigit then some (ch.toNat - '0'.toNat) else none

theorem digit_roundtrip : ∀ d : Fin 10, digitValue (Nat.digitChar d.val) = some d.val := by
  decide

def digitsValue : List Char → Nat → Option Nat
  | [], acc => some acc
  | ch :: tail, acc => (digitValue ch).bind fun d => digitsValue tail (10 * acc + d)

theorem digits_roundtrip (fuel n : Nat) (tail : List Char) (enough : n < fuel) :
    digitsValue (Nat.toDigitsCore 10 fuel n tail) 0 = digitsValue tail n := by
  induction fuel generalizing n tail with
  | zero => omega
  | succ fuel ih =>
    have digit : digitValue (Nat.digitChar (n % 10)) = some (n % 10) :=
      digit_roundtrip ⟨n % 10, by omega⟩
    rw [Nat.toDigitsCore]
    by_cases h : n / 10 = 0
    · simp only [h, ↓reduceIte, digitsValue, digit, Option.bind_some]
      congr 1
      omega
    · simp only [h, ↓reduceIte]
      rw [ih _ _ (by omega)]
      simp only [digitsValue, digit, Option.bind_some]
      congr 1
      omega

def amountOf (j : J) (key : String) : Option Nat := do
  let .str s := field j key | none
  if s.toList.isEmpty then none else digitsValue s.toList 0

theorem decimal_roundtrip (n : Nat) :
    digitsValue (toString n).toList 0 = some n :=
  digits_roundtrip (n+1) n [] (Nat.lt_succ_self _)

def decodeRow (j : J) : Option (String × Addr × Nat) := do
  return (text j "phase", text j "recipient", ← amountOf j "amount")

theorem amount_roundtrip {j k n} (h : field j k = .str (toString (n : Nat))) :
    amountOf j k = some n := by
  have hn : (toString n).toList.isEmpty = false := by
    change (Nat.toDigits 10 n).isEmpty = false
    have aux (fuel x : Nat) (xs : List Char) (hx : x < fuel) :
        (Nat.toDigitsCore 10 fuel x xs).isEmpty = false := by
      induction fuel generalizing x xs with
      | zero => omega
      | succ f ih =>
        rw [Nat.toDigitsCore]
        split
        · rfl
        · apply ih; omega
    exact aux _ _ _ (Nat.lt_succ_self _)
  simp [amountOf, h, show (toString n).data.isEmpty = false from hn]
  exact decimal_roundtrip n

theorem decode_allocation (r : String × Addr × Nat) :
    decodeRow (allocationRow r) = some r := by
  have p : text (allocationRow r) "phase" = r.1 := by rfl
  have a : text (allocationRow r) "recipient" = r.2.1 := by rfl
  have q : field (allocationRow r) "amount" = .str (toString r.2.2) := by rfl
  simp [decodeRow, p, a, amount_roundtrip q]

abbrev GrantView := String × Nat × Nat

def decodeGrant (j : J) : Option GrantView := do
  return (text j "id", ← amountOf j "awarded", ← amountOf j "unused")

def grantView (b : Batch) : GrantView :=
  (b.name, total b.rows, b.cap - total b.rows)

theorem decode_grant (b : Batch) : decodeGrant (grantRow b) = some (grantView b) := by
  have name : text (grantRow b) "id" = b.name := by rfl
  have a : field (grantRow b) "awarded" = .str (toString (total b.rows)) := by rfl
  have u : field (grantRow b) "unused" = .str (toString (b.cap - total b.rows)) := by rfl
  simp [decodeGrant, grantView, name, amount_roundtrip a, amount_roundtrip u]

theorem json_items (xs : List J) : items (toJson xs) = xs := by
  change (xs.toArray.map id).toList = xs
  simp

theorem awarded_sum (bs : List Batch) :
    ((bs.reverse.map grantView).map (fun g => g.2.1)).sum = total (flatten bs) := by
  simp only [List.map_map, List.map_reverse, List.sum_reverse_nat]
  induction bs with
  | nil => rfl
  | cons b bs ih =>
    change _ = total (b.rows ++ flatten bs)
    rw [total_append, ← ih, List.map_cons, List.sum_cons]
    rfl

theorem grant_caps {u c bs} (safe : Safe u c bs) :
    (bs.reverse.map grantView).map (fun g => g.2.1 + g.2.2) = bs.reverse.map Batch.cap := by
  rw [List.map_map]
  apply List.map_congr_left
  intro b mem
  exact Nat.add_sub_of_le (safe.capOk b (List.mem_reverse.mp mem))

/-- Read back both arrays from the returned JSON. Each decoded grant
    accounts for its full cap, even when several steps use the same phase. -/
theorem execute_accounting {j out} (ok : execute j = .ok out) :
    ∃ (rowsOut : List (String × Addr × Nat)) (grantsOut : List GrantView) (bs : List Batch) (u c : Nat),
      (rows out "allocations").map decodeRow = rowsOut.map some ∧
      (rows out "grants").map decodeGrant = grantsOut.map some ∧
      Safe u c bs ∧ rowsOut = ledger bs ∧
      bs.reverse.map batchKey = (rows j "steps").filterMap awardKey ∧
      grantsOut = bs.reverse.map grantView ∧
      readsAs j "budget" u ∧ readsAs j "perRecipient" c ∧
      total (rowsOut.map Prod.snd) ≤ u ∧ (∀ a, balance a (rowsOut.map Prod.snd) ≤ c) ∧
      (grantsOut.map (fun g => g.2.1)).sum = total (rowsOut.map Prod.snd) ∧
      grantsOut.map (fun g => (g.1, g.2.1 + g.2.2)) =
        ((rows j "steps").filterMap awardKey).map (fun k => (k.1, k.2.2)) := by
  obtain ⟨bs,u,c,ha,hg,safe,trace,bu,ce,tot,personal⟩ := execute_trace ok
  refine ⟨ledger bs, bs.reverse.map grantView, bs, u, c, ?_, ?_,
    safe, rfl, trace, rfl, bu, ce, tot, personal, ?_, ?_⟩
  · simp [rows, ha, json_items, allocations, Function.comp_def, decode_allocation]
  · simp [rows, hg, json_items, grants, Function.comp_def, decode_grant]
  · rw [ledger_total, awarded_sum]
  · rw [← trace, List.map_map, List.map_map]
    apply List.map_congr_left
    intro b mem
    simp only [Function.comp_apply, grantView, batchKey]
    rw [Nat.add_sub_of_le (safe.capOk b (List.mem_reverse.mp mem))]

end Janus
