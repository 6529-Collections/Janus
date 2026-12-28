import Std

/-! Janus WD21. The small trusted boundary here is Lean's natural numbers and lists.
    Entries record indivisible atomic units. A credit moves no real assets. -/
namespace Janus

abbrev Addr := String
abbrev Row := Addr × Nat
def maxUint : Nat := 2^256 - 1

def total : List Row → Nat
  | [] => 0
  | r :: rs => r.2 + total rs

def balance (a : Addr) : List Row → Nat
  | [] => 0
  | r :: rs => (if r.1 = a then r.2 else 0) + balance a rs

theorem balance_append (a) (xs ys : List Row) :
    balance a (xs ++ ys) = balance a xs + balance a ys := by
  induction xs with
  | nil => simp [balance]
  | cons x xs ih => simp [balance, ih, Nat.add_assoc]

theorem total_append (xs ys : List Row) :
    total (xs ++ ys) = total xs + total ys := by
  induction xs with
  | nil => simp [total]
  | cons x xs ih => simp [total, ih, Nat.add_assoc]

theorem balance_nonmember (a) (xs : List Row) (h : a ∉ xs.map Prod.fst) :
    balance a xs = 0 := by
  induction xs with
  | nil => rfl
  | cons r rs ih =>
    simp only [List.map, List.mem_cons, not_or] at h
    simp [balance, Ne.symm h.1, ih h.2]

-- Grouping may move credit but cannot manufacture any quantity.
def relabel (f : Addr → Addr) (xs : List Row) : List Row :=
  xs.map fun (a,q) => (f a,q)

theorem relabel_conserves (f : Addr → Addr) (xs : List Row) :
    total (relabel f xs) = total xs := by
  induction xs with
  | nil => rfl
  | cons r rs ih => exact congrArg (r.2 + ·) ih

def attribution (past : Addr → Addr) (binding : Option (Addr → Addr)) (a : Addr) :=
  (binding.getD past) a

def credit (past : Addr → Addr) (binding : Option (Addr → Addr))
    (successor : Addr → Addr) (xs : List Row) :=
  relabel successor (relabel (attribution past binding) xs)

theorem credit_conserves (p b s xs) : total (credit p b s xs) = total xs := by
  simp [credit, relabel_conserves]

theorem empty_successor (p b xs) : credit p b id xs = relabel (attribution p b) xs := by
  unfold credit
  generalize relabel _ xs = ys
  induction ys with
  | nil => rfl
  | cons r rs ih => exact congrArg (r :: ·) ih

theorem dated_ignores_static (f g cal s xs) :
    credit f (some cal) s xs = credit g (some cal) s xs := rfl

structure Batch where
  name : String
  phase : String
  cap : Nat
  rows : List Row

def flatten (bs : List Batch) := bs.flatMap Batch.rows

-- Check a whole batch against cumulative balances, including repeated recipients.
def post (budget ceiling : Nat) (prior : List Batch) (b : Batch) :
    Except String (List Batch) :=
  let all := b.rows ++ flatten prior
  if total all > maxUint then .error "E_OVERFLOW"
  else if total b.rows > b.cap then .error "E_CAP"
  else if total all > budget then .error "E_BUDGET"
  else if b.rows.any (fun r => balance r.1 all > ceiling) then .error "E_LIMIT"
  else .ok (b :: prior)

structure Safe (budget ceiling : Nat) (bs : List Batch) : Prop where
  budgetOk : total (flatten bs) ≤ budget
  widthOk : total (flatten bs) ≤ maxUint
  limitOk : ∀ a, balance a (flatten bs) ≤ ceiling
  capOk : ∀ b ∈ bs, total b.rows ≤ b.cap

theorem empty_safe (budget ceiling) : Safe budget ceiling [] := by
  constructor <;> simp [flatten, balance, total]

theorem post_safe {u c prior b next} (safe : Safe u c prior)
    (h : post u c prior b = .ok next) : Safe u c next := by
  unfold post at h
  simp only at h
  split at h
  · contradiction
  next width =>
    split at h
    · contradiction
    next cap =>
      split at h
      · contradiction
      next budget =>
        split at h
        · contradiction
        next limits =>
          cases h
          constructor
          · exact Nat.le_of_not_gt budget
          · exact Nat.le_of_not_gt width
          · intro a
            change balance a (b.rows ++ flatten prior) ≤ c
            by_cases member : a ∈ b.rows.map Prod.fst
            · obtain ⟨r, hr, e⟩ := List.mem_map.mp member
              subst a
              apply Nat.le_of_not_gt
              intro high
              exact limits (List.any_eq_true.mpr ⟨r,hr,decide_eq_true high⟩)
            · rw [balance_append, balance_nonmember _ _ member, Nat.zero_add]
              exact safe.limitOk a
          · intro t ht
            rcases List.mem_cons.mp ht with eq | earlier
            · subst t
              exact Nat.le_of_not_gt cap
            · exact safe.capOk t earlier

-- Inductive trace, with no bound on the number of phases or steps.
inductive Accepted (u c : Nat) : List Batch → Prop where
  | empty : Accepted u c []
  | step {past b next} : Accepted u c past → post u c past b = .ok next → Accepted u c next

theorem accepted_safe {u c bs} (h : Accepted u c bs) : Safe u c bs := by
  induction h with
  | empty => exact empty_safe _ _
  | step _ h ih => exact post_safe ih h

def unique : List Addr → List Addr
  | [] => []
  | a :: xs => a :: (unique xs).filter (· != a)

theorem unique_mem (x) (xs : List Addr) : x ∈ unique xs ↔ x ∈ xs := by
  induction xs with
  | nil => simp [unique]
  | cons a xs ih =>
    by_cases h : x = a <;> simp [unique, ih, h]

theorem unique_once (xs) : (unique xs).Nodup := by
  induction xs with
  | nil => exact List.nodup_nil
  | cons a xs ih =>
    apply List.nodup_cons.mpr
    exact ⟨by simp, ih.sublist List.filter_sublist⟩

end Janus
