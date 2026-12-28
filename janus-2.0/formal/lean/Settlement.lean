import Ledger
import Distribution

namespace Janus

theorem bonus_names (n xs) :
    (plusFirst n xs).map Prod.fst = xs.map Prod.fst := by
  induction xs generalizing n with
  | nil => simp [plusFirst]
  | cons r rs ih =>
    cases n <;> simp [plusFirst,ih]

theorem split_names (cap xs) :
    ((split cap xs).map Prod.fst).Perm (xs.map Prod.fst) := by
  unfold split
  rw [bonus_names]
  simpa [floors, Function.comp_def] using
    (List.mergeSort_perm xs (earlier cap (total xs))).map Prod.fst

theorem redistribution_names (room fuel cap xs) :
    (redistribute room fuel cap xs).map Prod.fst ⊆ xs.map Prod.fst := by
  induction fuel generalizing xs cap with
  | zero => simp [redistribute]
  | succ fuel ih =>
    simp only [redistribute]
    split
    · exact (split_names _ _).subset
    · intro a ha
      rw [List.map_append] at ha
      rcases List.mem_append.mp ha with h|h
      · obtain ⟨r,hr,rfl⟩ := List.mem_map.mp h
        obtain ⟨y,hy,rfl⟩ := List.mem_map.mp hr
        exact List.mem_map.mpr ⟨y,(List.mem_filter.mp hy).1,rfl⟩
      · obtain ⟨y,hy,rfl⟩ := List.mem_map.mp (ih _ _ h)
        exact List.mem_map.mpr ⟨y,(List.mem_filter.mp hy).1,rfl⟩

-- The largest remainders come first. Equal remainders use address order.
theorem earlier_trans (cap d a b c) (ab : earlier cap d a b) (bc : earlier cap d b c) :
    earlier cap d a c := by
  simp only [earlier,Bool.or_eq_true,Bool.and_eq_true,decide_eq_true_eq,beq_iff_eq] at *
  rcases ab with h|⟨ha,ab⟩ <;> rcases bc with h|⟨hb,bc⟩
  · left; omega
  · left; omega
  · left; omega
  · exact Or.inr ⟨ha.trans hb,String.le_trans ab bc⟩

theorem earlier_total (cap d a b) : earlier cap d a b || earlier cap d b a := by
  simp only [earlier,Bool.or_eq_true,Bool.and_eq_true,decide_eq_true_eq,beq_iff_eq]
  rcases Nat.lt_trichotomy (cap*a.2 % d) (cap*b.2 % d) with h|h|h
  · exact .inr (.inl h)
  · rcases String.le_total a.1 b.1 with ab|ba
    · exact .inl (.inr ⟨h,ab⟩)
    · exact .inr (.inr ⟨h.symm,ba⟩)
  · exact .inl (.inl h)

theorem remainder_order (cap d : Nat) (xs : List Row) :
    (xs.mergeSort (earlier cap d)).Pairwise (fun a b => earlier cap d a b = true) :=
  List.sorted_mergeSort (le := earlier cap d) (earlier_trans cap d) (earlier_total cap d) xs

theorem bonus_prefix (xs : List Row) (k : Nat) :
    plusFirst k xs = ((xs.take k).map fun r => (r.1,r.2+1)) ++ xs.drop k := by
  induction xs generalizing k with
  | nil => simp [plusFirst]
  | cons x xs ih =>
    cases k <;> simp [plusFirst, ih]

-- Award calculations carry their total through the reorder into settlement.
structure Payment (expected : Nat) where
  rows : List Row
  exactCost : total rows = expected

def target (ceiling : Bool) (cap : Nat) (room : Addr → Nat) (ws : List Row) : Nat :=
  if ceiling then min cap (total (seatsLeft room ws)) else if ws.isEmpty then 0 else cap

def distribution (ceiling : Bool) (cap : Nat) (room : Addr → Nat) (ws : List Row) :=
  if ceiling then constrained cap room ws else split cap ws

theorem listed_split (ceiling cap room ws) (nd : (ws.map Prod.fst).Nodup)
    (pos : ∀ r ∈ ws, 0 < r.2) :
    total (sums (ws.map Prod.fst) (distribution ceiling cap room ws)) =
      target ceiling cap room ws := by
  cases ceiling
  · simp only [distribution,target,Bool.false_eq_true,if_false]
    rw [sums_total _ nd _ (split_names _ _).subset]
    cases ws with
    | nil => simp [split, floors, total, plusFirst]
    | cons r rs =>
      have h := pos r (by simp)
      exact split_exact _ _ (by simp only [total]; omega)
  · exact (sums_total _ nd _ (redistribution_names _ _ _ _)).trans
      (constrained_exact cap room ws pos)

def splitPayment (ceiling cap room ws) (nd : (ws.map Prod.fst).Nodup)
    (pos : ∀ r ∈ ws, 0 < r.2) : Payment (target ceiling cap room ws) :=
  ⟨sums (ws.map Prod.fst) (distribution ceiling cap room ws),listed_split _ _ _ _ nd pos⟩

def demands (room : Addr → Nat) (xs : List Row) :=
  xs.map fun r => (r.1,min r.2 (room r.1))

def roundPayment (cap : Nat) (room : Addr → Nat) (xs : List Row)
    (bounded : ∀ a, room a ≤ maxUint) : Payment (min cap (total (demands room xs))) :=
  ⟨rounds (demands room xs) cap, rounds_exact _ _ (by
    intro r hr
    obtain ⟨y,_,rfl⟩ := List.mem_map.mp hr
    exact Nat.le_trans (Nat.min_le_right _ _) (bounded _))⟩

theorem round_order (cap room xs bounded) :
    Fair (demands room xs) (roundPayment cap room xs bounded).rows ∧
    ∃ k, Band k (demands room xs) (roundPayment cap room xs bounded).rows :=
  ⟨rounds_fair _ _, rounds_band _ _⟩

end Janus
