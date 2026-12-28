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

def stockAmount (j : J) (key : String) : Run Nat := do
  ensure (has j key) "E_SCHEMA"
  let s := text j key
  let some n := s.toNat? | throw "E_SCHEMA"
  ensure (toString n == s) "E_SCHEMA"
  return n

-- Only the envelope quantities defer range checks. Amounts in prepared
-- evidence and accepted entries have already passed their own Uint checks.
def stockEntry (j : J) (key : String) : Run Nat := do
  let n ← stockAmount j key
  ensure (n ≤ maxUint) "E_SCHEMA"
  return n

theorem stock_missing {j : J} {k : String} (absent : has j k = false) :
    stockAmount j k = .error "E_SCHEMA" := by
  simp [stockAmount, absent, ensure]
  <;> rfl

theorem stock_malformed {j : J} {k : String} (present : has j k = true)
    (bad : (text j k).toNat? = none) :
    stockAmount j k = .error "E_SCHEMA" := by
  simp [stockAmount, present, ensure, bad]
  <;> rfl

theorem stock_spelling {j k n} (ok : stockAmount j k = .ok n) :
    text j k = toString n := by
  unfold stockAmount at ok
  cases h : has j k <;> simp [h, ensure, bind, Except.bind, pure, Except.pure] at ok
  cases hv : (text j k).toNat? with
  | none => simp [hv] at ok
  | some v =>
    by_cases e : toString v = text j k
    · simp [hv, e] at ok
      subst n
      exact e.symm
    · simp [hv, e] at ok

theorem stock_range {s : Stock} (bad : maxUint < s.capacity ∨ maxUint < s.committed) :
    s.reconcile = .error "E_STOCK" := by
  have h : s.capacity > maxUint ∨ s.committed > s.capacity := by omega
  simp [Stock.reconcile, h]

def stockRows (j : J) : Run (List (Nat × Nat) × List Nat) := do
  let .arr evidence := field j "evidence" | throw "E_SCHEMA"
  let .arr entries := field j "entries" | throw "E_SCHEMA"
  let awards ← evidence.toList.mapM fun r => do
    return (← stockEntry r "award", ← stockEntry r "released")
  let debits ← entries.toList.mapM fun r => stockEntry r "awarded"
  return (awards, debits)

def accountStock (j : J) : Run J := do
  let capacity ← stockAmount j "capacity"
  let committed ← stockAmount j "committed"
  let (awards, debits) ← stockRows j
  let s : Stock := ⟨capacity, committed, awards, debits⟩
  return .str (toString (← s.reconcile))

theorem account_bad_capacity {j} (bad : stockAmount j "capacity" = .error "E_SCHEMA") :
    accountStock j = .error "E_SCHEMA" := by
  simp [accountStock, bad, bind, Except.bind]

theorem account_bad_committed {j n} (cap : stockAmount j "capacity" = .ok n)
    (bad : stockAmount j "committed" = .error "E_SCHEMA") :
    accountStock j = .error "E_SCHEMA" := by
  simp [accountStock, cap, bad, bind, Except.bind]

theorem account_reconcile {j n m a d} (cap : stockAmount j "capacity" = .ok n)
    (used : stockAmount j "committed" = .ok m) (rowsOk : stockRows j = .ok (a, d)) :
    accountStock j = (do
      let left ← Stock.reconcile ⟨n, m, a, d⟩
      return .str (toString left)) := by
  simp [accountStock, cap, used, rowsOk, bind, Except.bind]

theorem account_range {j n m a d} (cap : stockAmount j "capacity" = .ok n)
    (used : stockAmount j "committed" = .ok m) (rowsOk : stockRows j = .ok (a, d))
    (bad : maxUint < n ∨ maxUint < m) : accountStock j = .error "E_STOCK" := by
  rw [account_reconcile cap used rowsOk, stock_range (s := ⟨n, m, a, d⟩) bad]
  rfl

end Janus
