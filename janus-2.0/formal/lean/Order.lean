import Selection

namespace Janus

-- Directions reduce to ascending integer comparisons. Exact ties use
-- the optional digest, followed by the subject address.
def score (ts : Tables) (rule : J) (a : Addr) : Int :=
  let n := value ts (text rule "input") a
  if text rule "direction" == "desc" then -n else n

def tieOrder (tie : Addr → String) (a b : Addr) : Bool :=
  decide (tie a ≤ tie b ∧ (tie a = tie b → a ≤ b))

theorem tie_trans (tie a b c) (ab : tieOrder tie a b) (bc : tieOrder tie b c) :
    tieOrder tie a c := by
  simp only [tieOrder, decide_eq_true_eq] at *
  refine ⟨String.le_trans ab.1 bc.1, fun h => ?_⟩
  have eq := String.le_antisymm ab.1 (by rw [h]; exact bc.1)
  exact String.le_trans (ab.2 eq) (bc.2 (eq.symm.trans h))

theorem tie_total (tie a b) : tieOrder tie a b || tieOrder tie b a := by
  by_cases h : tie a = tie b
  · simpa [tieOrder,h] using String.le_total a b
  · simpa [tieOrder,h,Ne.symm h] using String.le_total (tie a) (tie b)

def precedes (ts : Tables) (tie : Addr → String) : List J → Addr → Addr → Bool
  | [], a, b => tieOrder tie a b
  | r::rs, a, b =>
    let x := score ts r a
    let y := score ts r b
    if x = y then precedes ts tie rs a b else decide (x < y)

theorem rank_trans (ts tie rules a b c)
    (ab : precedes ts tie rules a b) (bc : precedes ts tie rules b c) :
    precedes ts tie rules a c := by
  induction rules with
  | nil => exact tie_trans _ _ _ _ ab bc
  | cons r rs ih =>
    simp only [precedes] at ab bc ⊢
    split at ab <;> split at bc <;> split
    all_goals first | exact ih ab bc | simp only [decide_eq_true_eq] at *; omega

theorem rank_total (ts tie rules a b) :
    precedes ts tie rules a b || precedes ts tie rules b a := by
  induction rules with
  | nil => exact tie_total _ _ _
  | cons r rs ih =>
    by_cases h : score ts r a = score ts r b
    · simpa [precedes,h] using ih
    · simp [precedes,h,Ne.symm h]; omega

def comparator (s : J) (ts : Tables) :=
  precedes ts (text (field s "ties")) (rows s "by")

def ranked (s : J) (ts : Tables) (ns : Names) := ns.mergeSort (comparator s ts)

theorem ranked_sorted (s ts ns) :
    (ranked s ts ns).Perm ns ∧ (ranked s ts ns).Pairwise (fun a b => comparator s ts a b = true) := by
  exact ⟨List.mergeSort_perm _ _, List.sorted_mergeSort (le := comparator s ts) (rank_trans ts _ _) (rank_total ts _ _) ns⟩

def eligible (s : J) (ts : Tables) (a : Addr) : Bool :=
  let n := value ts (text s "input") a
  decide (signed s "min" ≤ n ∧ n ≤ signed s "max" (Int.ofNat maxUint))

def qualified (s : J) (ts : Tables) (ns : Names) := ns.filter (eligible s ts)

theorem filter_exact (s ts ns a) :
    a ∈ qualified s ts ns ↔ a ∈ ns ∧
    signed s "min" ≤ value ts (text s "input") a ∧
    value ts (text s "input") a ≤ signed s "max" (Int.ofNat maxUint) := by
  simp [qualified,eligible]

end Janus
