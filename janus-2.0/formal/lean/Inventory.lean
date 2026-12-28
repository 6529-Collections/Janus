import Engine

/-! A single stock key after family, link, time and authorization checks.
Each row gives the original award and its release, zero if absent.
The issuer supplies committed stock separately, including unlisted obligations. -/
namespace Janus
open Lean

structure Stock where
  capacity : Nat
  committed : Nat
  evidence : List (Nat × Nat)
  debits : List Nat

def outstanding (xs : List (Nat × Nat)) : Nat :=
  (xs.map fun (gross, released) => gross - released).sum

def Stock.reconcile (s : Stock) : Run Nat :=
  if s.capacity > maxUint ∨ s.committed > s.capacity then .error "E_STOCK"
  else if !(s.evidence.all fun r => decide (r.2 ≤ r.1)) ∨
          outstanding s.evidence > s.committed then .error "E_COMMITTED"
  else if s.committed + s.debits.sum > s.capacity then .error "E_INVENTORY"
  else .ok (s.capacity - (s.committed + s.debits.sum))

theorem stock_conservation {s : Stock} {left : Nat} (ok : s.reconcile = .ok left) :
    s.committed + s.debits.sum + left = s.capacity ∧
    outstanding s.evidence ≤ s.committed ∧
    s.capacity ≤ maxUint ∧
    (∀ r ∈ s.evidence, r.2 ≤ r.1) := by
  unfold Stock.reconcile at ok
  split at ok
  · contradiction
  split at ok
  · contradiction
  next h =>
    simp at h
    split at ok
    · contradiction
    have eq := Except.ok.inj ok
    exact ⟨by omega, h.2, by omega, fun ⟨a, b⟩ => h.1 a b⟩

theorem releases_exact (xs : List (Nat × Nat)) (valid : ∀ r ∈ xs, r.2 ≤ r.1) :
    outstanding xs + (xs.map Prod.snd).sum = (xs.map Prod.fst).sum := by
  induction xs with
  | nil => rfl
  | cons r xs ih =>
    have head := valid r (by simp)
    have tail := ih (fun q mem => valid q (by simp [mem]))
    simp [outstanding] at tail ⊢
    omega

theorem book_capacity {stocks : List Stock}
    (accepted : ∀ s ∈ stocks, ∃ n, s.reconcile = .ok n) :
    ∀ s ∈ stocks, s.committed + s.debits.sum ≤ s.capacity ∧
      outstanding s.evidence + (s.evidence.map Prod.snd).sum =
        (s.evidence.map Prod.fst).sum := by
  intro s mem
  obtain ⟨n, hn⟩ := accepted s mem
  obtain ⟨totalEq, _, _, valid⟩ := stock_conservation hn
  exact ⟨by omega, releases_exact _ valid⟩

def accountStock (j : J) : Run J := do
  let s : Stock := ⟨num j "capacity", num j "committed",
    (rows j "evidence").map fun r => (num r "award", num r "released"),
    (rows j "entries").map fun r => num r "awarded"⟩
  return .str (toString (← s.reconcile))

end Janus
