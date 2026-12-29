import Std

/-! WD42 policy lemmas. A dimension can stand for a resource, personal
limit or upper quota. All values are exact counts after validation. -/
namespace Janus

abbrev Quantities (n : Nat) := Fin n → Nat

def commitBundle {n : Nat} (available cost : Quantities n) : Option (Quantities n) :=
  if ∀ i, cost i ≤ available i then
    some (fun i => available i - cost i)
  else none

theorem bundle_conserves {n : Nat} {available cost remaining : Quantities n}
    (h : commitBundle available cost = some remaining) (i : Fin n) :
    cost i + remaining i = available i := by
  unfold commitBundle at h
  split at h
  · rename_i ok
    cases h
    have := ok i
    simp only
    omega
  · contradiction

theorem bundle_atomic {n : Nat} (available cost : Quantities n)
    (i : Fin n) (h : available i < cost i) :
    commitBundle available cost = none := by
  unfold commitBundle
  split
  · rename_i ok
    have := ok i
    omega
  · rfl

/-! Score times 2^n plus inclusion bits implements the priority tie rule.
The search theorem quantifies over the supplied list of portfolios. -/
structure Portfolio where
  objective : Nat
  bits : Nat

def policyKey (n : Nat) (p : Portfolio) := p.objective * 2 ^ n + p.bits

theorem preference_dominates {n : Nat} {p q : Portfolio}
    (smaller : p.objective < q.objective) (bounded : p.bits < 2 ^ n) :
    policyKey n p < policyKey n q := by
  have h := Nat.mul_le_mul_right (2 ^ n) smaller
  rw [Nat.succ_mul] at h
  unfold policyKey
  omega

def choosePortfolio (n : Nat) : List Portfolio → Option Portfolio
  | [] => none
  | x :: xs =>
    match choosePortfolio n xs with
    | none => some x
    | some y => if policyKey n x ≥ policyKey n y then some x else some y

theorem best_portfolio (n : Nat) (xs : List Portfolio) :
    match choosePortfolio n xs with
    | none => xs = []
    | some y => y ∈ xs ∧ ∀ z ∈ xs, policyKey n z ≤ policyKey n y := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    simp only [choosePortfolio]
    cases h : choosePortfolio n xs with
    | none =>
      rw [h] at ih
      simp only at ih
      subst xs
      simp
    | some y =>
      rw [h] at ih
      simp only at ih
      by_cases ge : policyKey n x ≥ policyKey n y
      · simp only [if_pos ge]
        exact ⟨List.mem_cons_self, fun z hz => by
          rcases List.mem_cons.mp hz with rfl | hz
          · exact Nat.le_refl _
          · exact Nat.le_trans (ih.2 z hz) ge⟩
      · simp only [if_neg ge]
        exact ⟨List.mem_cons_of_mem _ ih.1, fun z hz => by
          rcases List.mem_cons.mp hz with rfl | hz
          · omega
          · exact ih.2 z hz⟩

/-! Awarding one atomic unit moves precisely one unit of supply.
Induction covers any sequence of recipients admissible under the ceiling. -/
inductive Give {n : Nat} (limit : Quantities n) :
    Nat → Quantities n → Nat → Quantities n → Prop where
  | stop (b : Nat) (x : Quantities n) : Give limit b x b x
  | next {b c : Nat} {x y : Quantities n} (i : Fin n) (room : x i < limit i)
      (tail : Give limit b (fun j => if j = i then x j + 1 else x j) c y) :
      Give limit (b+1) x c y

theorem share_bounds {n : Nat} {limit x y : Quantities n} {b c : Nat}
    (steps : Give limit b x c y) (ok : ∀ j, x j ≤ limit j) :
    c ≤ b ∧ ∀ j, x j ≤ y j ∧ y j ≤ limit j := by
  induction steps with
  | stop => exact ⟨Nat.le_refl _, fun j => ⟨Nat.le_refl _, ok j⟩⟩
  | next i room _ ih =>
    have h := ih (fun j => by
      dsimp only
      split
      · subst j; omega
      · exact ok j)
    refine ⟨Nat.le.step h.1, fun j => ⟨?_, (h.2 j).2⟩⟩
    have hj := (h.2 j).1
    dsimp only at hj
    split at hj <;> omega

def reserve (capacity accepted held : Nat) : Option Nat :=
  if accepted + held ≤ capacity then some (capacity - (accepted + held)) else none

theorem acceptance_preserves (capacity accepted held : Nat) :
    reserve capacity accepted (held + 1) = reserve capacity (accepted + 1) held := by
  unfold reserve
  rw [show accepted + (held + 1) = accepted + 1 + held by omega]

def acceptOffer (expiry now : Nat) (qualified : Bool) : Bool :=
  qualified && decide (now < expiry)

theorem expiry_precedes_acceptance (expiry now : Nat) (qualified : Bool)
    (late : expiry ≤ now) : acceptOffer expiry now qualified = false := by
  simp [acceptOffer, Nat.not_lt.mpr late]

/-- Each preferred, mutually acceptable place has enough strictly better
occupants to fill it. Rank zero is the best priority. -/
structure Challenge where
  seats : Nat
  applicantRank : Nat
  occupantRanks : List Nat

def wouldBlock (p : Challenge) : Prop :=
  p.occupantRanks.length < p.seats ∨ ∃ r ∈ p.occupantRanks, p.applicantRank < r

def rejectionValid (p : Challenge) : Bool :=
  decide (p.occupantRanks.length = p.seats) &&
    p.occupantRanks.all (fun r => decide (r < p.applicantRank))

theorem no_blocking_pair {preferred : List Challenge}
    (cert : preferred.all rejectionValid = true) (p : Challenge) (hp : p ∈ preferred) :
    ¬ wouldBlock p := by
  have h := List.all_eq_true.mp cert p hp
  simp [rejectionValid] at h
  rintro (vacancy | ⟨r, hr, worse⟩)
  · have := h.1
    omega
  · have := h.2 r hr
    omega

theorem choose_feasible {n : Nat} {xs : List Portfolio} {y : Portfolio}
    (feasible : Portfolio → Bool)
    (choice : choosePortfolio n (xs.filter feasible) = some y) :
    y ∈ xs ∧ feasible y = true ∧
    ∀ z ∈ xs, feasible z = true → policyKey n z ≤ policyKey n y := by
  have h := best_portfolio n (xs.filter feasible)
  rw [choice] at h
  simp only at h
  obtain ⟨a,b⟩ := List.mem_filter.mp h.1
  exact ⟨a,b,fun z mem good => h.2 z (List.mem_filter.mpr ⟨mem,good⟩)⟩

/-! All covered source rows for a single person and resource. A retired
unit closes the old award without changing the gross amount received. -/
structure CreditRow where
  received : Nat
  used : Nat
  bounded : used ≤ received

def closeCredits (xs : List CreditRow) : List CreditRow :=
  xs.map (fun r => ⟨r.received, r.received, Nat.le_refl _⟩)

def openCredit (xs : List CreditRow) : Nat :=
  (xs.map (fun r => r.received - r.used)).sum

theorem close_exact (xs : List CreditRow) :
    ((closeCredits xs).map CreditRow.used).sum =
      (xs.map CreditRow.used).sum + openCredit xs := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    have h := x.bounded
    simp only [closeCredits, openCredit, List.map_cons, List.sum_cons] at ih ⊢
    omega

theorem close_preserves_receipts (xs : List CreditRow) :
    (closeCredits xs).map CreditRow.received = xs.map CreditRow.received := by
  simp [closeCredits, Function.comp_def]

theorem close_idempotent (xs : List CreditRow) :
    closeCredits (closeCredits xs) = closeCredits xs := by
  simp [closeCredits, Function.comp_def]

theorem no_repeated_credit (prior fresh : List CreditRow) :
    openCredit (closeCredits prior ++ fresh) = openCredit fresh := by
  induction prior with
  | nil => rfl
  | cons x xs ih =>
    simp only [closeCredits, openCredit, List.map_cons, List.cons_append, List.sum_cons,
      Nat.sub_self, Nat.zero_add] at ih ⊢
    exact ih

end Janus
