import Core

namespace Janus

def plusFirst : Nat → List Row → List Row
  | _, [] => []
  | 0, rows => rows
  | n+1, (a,q)::rows => (a,q+1) :: plusFirst n rows

theorem bonus_sum (rows n) (bound : n ≤ rows.length) :
    total (plusFirst n rows) = total rows + n := by
  induction rows generalizing n with
  | nil => simp at bound; simp [bound, total, plusFirst]
  | cons r rs ih =>
    cases n with
    | zero => simp [plusFirst]
    | succ n =>
      simp at bound
      simp only [plusFirst, total, ih n bound]
      omega

def floors (c d : Nat) (xs : List Row) :=
  xs.map fun (v,w) => (v,c*w/d)

theorem floor_bounds (c d : Nat) (hd : 0 < d) (xs : List Row) :
    d * total (floors c d xs) ≤ c * total xs ∧
    c * total xs ≤ d * (total (floors c d xs) + xs.length) := by
  induction xs with
  | nil => simp [floors,total]
  | cons r rs ih =>
    change d * (c*r.2/d + total (floors c d rs)) ≤ c * (r.2 + total rs) ∧
      c * (r.2 + total rs) ≤ d * (c*r.2/d + total (floors c d rs) + (rs.length + 1))
    have eq := Nat.mod_add_div (c*r.2) d
    have lt := Nat.mod_lt (c*r.2) hd
    simp only [Nat.mul_add, Nat.mul_one] at ih ⊢
    omega

theorem total_perm {xs ys : List Row} (h : xs.Perm ys) : total xs = total ys := by
  induction h with
  | nil => rfl
  | cons a _ ih => simp [total,ih]
  | swap => simp only [total]; omega
  | trans _ _ a b => exact a.trans b

def earlier (c d : Nat) (x y : Row) : Bool :=
  let u := c*x.2%d
  let v := c*y.2%d
  u > v || (u == v && x.1 ≤ y.1)

def split (cap : Nat) (xs : List Row) : List Row :=
  let d := total xs
  let base := floors cap d (xs.mergeSort (earlier cap d))
  plusFirst (cap - total base) base

theorem split_exact (cap : Nat) (xs : List Row) (positive : 0 < total xs) :
    total (split cap xs) = cap := by
  let d := total xs
  let sorted := xs.mergeSort (earlier cap d)
  have perm : sorted.Perm xs := List.mergeSort_perm _ _
  have bounds := floor_bounds cap d positive sorted
  rw [total_perm perm, Nat.mul_comm cap (total xs)] at bounds
  have lo := Nat.le_of_mul_le_mul_left bounds.1 positive
  have hi := Nat.le_of_mul_le_mul_left bounds.2 positive
  change total (plusFirst (cap - total (floors cap d sorted))
    (floors cap d sorted)) = cap
  rw [bonus_sum]
  · omega
  · rw [show (floors cap d sorted).length = sorted.length by simp [floors]]
    omega

-- For a capped split, compare exact ratios before rounding. Saturated rows
-- leave together. Remaining rows keep their original weights.
def seatsLeft (room : Addr → Nat) (xs : List Row) :=
  xs.map fun r => (r.1,room r.1)

def saturated (room : Addr → Nat) (c d : Nat) (r : Row) :=
  decide (c*r.2 ≥ room r.1 * d)

theorem partition_room (room : Addr → Nat) (c d : Nat) (xs : List Row) :
    let p := saturated room c d
    let fixed := seatsLeft room (xs.filter p)
    let rest := xs.filter (!p ·)
    total fixed + total (seatsLeft room rest) = total (seatsLeft room xs) ∧
    fixed.length + rest.length = xs.length ∧
    total fixed * d ≤ c * total xs ∧
    (fixed = [] → c * total xs ≤ total (seatsLeft room xs) * d) := by
  dsimp only
  induction xs with
  | nil => simp [seatsLeft,total]
  | cons r rs ih =>
    by_cases h : c*r.2 ≥ room r.1 * d
    · have e : saturated room c d r = true := decide_eq_true h
      simp only [List.filter_cons,e,Bool.not_true,if_true, Bool.false_eq_true, if_false,
        seatsLeft, List.map_cons, total, List.length_cons, Nat.add_mul, Nat.mul_add] at *
      exact ⟨by omega, by omega, by omega, by simp⟩
    · have e : saturated room c d r = false := decide_eq_false h
      simp only [List.filter_cons,e,Bool.not_false,if_true, Bool.false_eq_true, if_false,
        seatsLeft, List.map_cons, total, List.length_cons, Nat.add_mul, Nat.mul_add] at *
      exact ⟨by omega, by omega, by omega, fun he => by have := ih.2.2.2 he; omega⟩

def redistribute (room : Addr → Nat) : Nat → Nat → List Row → List Row
  | 0, _, _ => []
  | fuel+1, cap, xs =>
    let d := total xs
    let full := saturated room cap d
    let fixed := seatsLeft room (xs.filter full)
    if fixed.isEmpty then split cap xs
    else fixed ++ redistribute room fuel (cap-total fixed) (xs.filter (!full ·))

def constrained (cap : Nat) (room : Addr → Nat) (xs : List Row) :=
  redistribute room xs.length cap xs

theorem redistribute_exact (room : Addr → Nat) (fuel cap : Nat) (xs : List Row)
    (enough : xs.length ≤ fuel) (pos : ∀ r ∈ xs, 0 < r.2) :
    total (redistribute room fuel cap xs) = min cap (total (seatsLeft room xs)) := by
  induction fuel generalizing xs cap with
  | zero =>
    simp at enough
    simp [enough, redistribute, total, seatsLeft]
  | succ fuel ih =>
    by_cases empty : xs = []
    · simp [empty, redistribute, seatsLeft, split, floors, total, plusFirst]
    have hd : 0 < total xs := by
      cases xs with
      | nil => contradiction
      | cons x rest => have := pos x (by simp); simp only [total]; omega
    let p := saturated room cap (total xs)
    let fixed := seatsLeft room (xs.filter p)
    let rest := xs.filter (!p ·)
    obtain ⟨parts, sizes, le, base⟩ := partition_room room cap (total xs) xs
    change total fixed + total (seatsLeft room rest) = _ at parts
    change fixed.length + rest.length = _ at sizes
    have bound : total fixed ≤ cap := Nat.le_of_mul_le_mul_right le hd
    change total (if fixed.isEmpty then split cap xs else
      fixed ++ redistribute room fuel (cap-total fixed) rest) = _
    split
    next h =>
      have eq : fixed = [] := by simpa using h
      have := Nat.le_of_mul_le_mul_right (base eq) hd
      rw [split_exact _ _ hd]; omega
    next h =>
      have ne : fixed.length ≠ 0 := by simpa using h
      rw [total_append, ih (cap-total fixed) rest (by omega)
        (fun r hr => pos r (List.mem_filter.mp hr).1)]
      omega

theorem constrained_exact (cap room xs) (pos : ∀ r ∈ xs, 0 < (r : Row).2) :
    total (constrained cap room xs) = min cap (total (seatsLeft room xs)) :=
  redistribute_exact _ _ _ _ (Nat.le_refl _) pos

-- Unsaturated rows have at least one unit of room above the floor.
theorem plus_bound (room : Addr → Nat) (n : Nat) (xs : List Row)
    (strict : ∀ r ∈ xs, r.2 < room r.1) :
    ∀ r ∈ plusFirst n xs, r.2 ≤ room r.1 := by
  induction xs generalizing n with
  | nil => simp [plusFirst]
  | cons r rs ih =>
    cases n with
    | zero => exact fun y hy => Nat.le_of_lt (strict y hy)
    | succ n =>
      simp only [plusFirst,List.mem_cons,forall_eq_or_imp]
      exact ⟨strict r (by simp), ih n (fun y hy => strict y (by simp [hy]))⟩

theorem redistribute_bound (room : Addr → Nat) (fuel cap : Nat) (xs : List Row) :
    ∀ r ∈ redistribute room fuel cap xs, r.2 ≤ room r.1 := by
  induction fuel generalizing cap xs with
  | zero => simp [redistribute]
  | succ fuel ih =>
    simp only [redistribute]
    split
    next h =>
      unfold split
      apply plus_bound
      intro r hr
      obtain ⟨y,hy,rfl⟩ := List.mem_map.mp hr
      have src : y ∈ xs := (List.mergeSort_perm _ _).mem_iff.mp hy
      have lt : cap*y.2 < room y.1 * total xs := by
        apply Classical.byContradiction
        intro bad
        have mem : (y.1,room y.1) ∈ seatsLeft room
            (xs.filter (saturated room cap (total xs))) :=
          List.mem_map.mpr ⟨y,List.mem_filter.mpr ⟨src,decide_eq_true (show cap*y.2 ≥ room y.1 * total xs by omega)⟩,rfl⟩
        simp [List.isEmpty_iff.mp h] at mem
      have hd : 0 < total xs := by
        apply Classical.byContradiction
        intro bad
        rw [show total xs = 0 by omega, Nat.mul_zero] at lt
        omega
      exact (Nat.div_lt_iff_lt_mul hd).mpr lt
    next =>
      intro r hr
      rcases List.mem_append.mp hr with h|h
      · obtain ⟨y,_,rfl⟩ := List.mem_map.mp h
        exact Nat.le_refl _
      · exact ih _ _ r h

theorem saturation_paid (cap : Nat) (room : Addr → Nat) (xs : List Row) (r : Row) (mem : r ∈ xs)
    (full : cap * r.2 ≥ room r.1 * total xs) :
    (r.1,room r.1) ∈ constrained cap room xs := by
  have fixed : (r.1,room r.1) ∈ seatsLeft room (xs.filter (saturated room cap (total xs))) :=
    List.mem_map.mpr ⟨r,List.mem_filter.mpr ⟨mem,decide_eq_true full⟩,rfl⟩
  obtain ⟨n,h⟩ := Nat.exists_eq_succ_of_ne_zero (Nat.ne_of_gt (List.length_pos_of_mem mem))
  unfold constrained
  rw [h,redistribute]
  split
  next he => simp [List.isEmpty_iff.mp he] at fixed
  next => exact List.mem_append_left _ fixed

-- A monotone predicate on [lo,hi], with a true lower endpoint.
def lastTrue (ok : Nat → Bool) : Nat → Nat → Nat → Nat
  | 0, lo, _ => lo
  | n+1, lo, hi =>
    if lo ≥ hi then lo else
    let mid := (lo+hi+1)/2
    if ok mid then lastTrue ok n mid hi else lastTrue ok n lo (mid-1)

def spend (xs : List Row) (k : Nat) := total (xs.map fun r => (r.1,min k r.2))

def finish : Nat → Nat → List Row → List Row
  | _, _, [] => []
  | k, extra, (a,q)::xs =>
    let inc := if k < q ∧ 0 < extra then 1 else 0
    (a,min k q + inc) :: finish k (extra-inc) xs

def rounds (xs : List Row) (cap : Nat) :=
  let k := lastTrue (fun n => spend xs n ≤ cap) 256 0 maxUint
  finish k (cap - spend xs k) xs

-- At a partial pass a later recipient cannot get an extra unit past
-- an earlier recipient who still has unmet demand.
def Fair : List Row → List Row → Prop
  | [], [] => True
  | (a,q)::xs, (b,z)::ys =>
    a = b ∧ z ≤ q ∧ (z < q → ∀ r ∈ ys, r.2 ≤ z) ∧ Fair xs ys
  | _, _ => False

theorem finish_bound (k n xs) : ∀ r ∈ finish k n xs, r.2 ≤ k + min n 1 := by
  induction xs generalizing n with
  | nil => simp [finish]
  | cons x xs ih =>
    intro r h
    simp only [finish, List.mem_cons] at h
    rcases h with h|h
    · subst r; simp only; split <;> omega
    · have := ih _ r h
      split at this <;> omega

theorem finish_fair (k n xs) : Fair xs (finish k n xs) := by
  induction xs generalizing n with
  | nil => trivial
  | cons x xs ih =>
    simp only [finish, Fair]
    refine ⟨trivial, by split <;> omega, ?_, ih _⟩
    intro h r hr
    have bound := finish_bound _ _ _ r hr
    split at h <;> split at bound <;> split <;> omega

-- Every unsatisfied demand receives the common level or one more unit.
def Band (k : Nat) : List Row → List Row → Prop
  | [], [] => True
  | (_,q)::xs, (_,z)::ys => min q k ≤ z ∧ z ≤ k+1 ∧ Band k xs ys
  | _, _ => False

theorem finish_band (k n xs) : Band k xs (finish k n xs) := by
  induction xs generalizing n with
  | nil => trivial
  | cons x xs ih =>
    simp only [finish,Band]
    exact ⟨by omega, by split <;> omega, ih _⟩

theorem rounds_band (xs cap) : ∃ k, Band k xs (rounds xs cap) :=
  ⟨_,finish_band _ _ _⟩

theorem rounds_fair (xs cap) : Fair xs (rounds xs cap) := finish_fair _ _ _

theorem boundary (ok : Nat → Bool) (n lo hi : Nat)
    (range : lo ≤ hi) (width : hi - lo < 2^n) (start : ok lo = true) :
    let k := lastTrue ok n lo hi
    ok k = true ∧ (k = hi ∨ ok (k+1) = false) := by
  induction n generalizing lo hi with
  | zero =>
    rw [Nat.pow_zero] at width
    exact ⟨start, Or.inl (by simp only [lastTrue]; omega)⟩
  | succ n ih =>
    rw [Nat.pow_succ] at width
    simp only [lastTrue]
    split
    · exact ⟨start, Or.inl (by omega)⟩
    split
    next h => exact ih _ _ (by omega) (by omega) h
    next h =>
      let mid := (lo+hi+1)/2
      have eq : mid-1+1 = mid := by unfold mid; omega
      obtain ⟨good,stop⟩ := ih lo (mid-1) (by unfold mid; omega) (by unfold mid; omega) start
      refine ⟨good, Or.inr ?_⟩
      rcases stop with done|done
      · rw [done,eq]; exact Bool.eq_false_iff.mpr h
      · exact done

theorem spend_bounds (xs : List Row) (k : Nat) :
    spend xs k ≤ spend xs (k+1) ∧ spend xs (k+1) ≤ total xs := by
  induction xs with
  | nil => simp [spend,total]
  | cons y ys h => simp only [spend,List.map_cons,total] at *; omega

theorem finish_total (k extra xs) :
    total (finish k extra xs) = min (spend xs k + extra) (spend xs (k+1)) := by
  induction xs generalizing extra with
  | nil => simp [finish,spend,total]
  | cons x xs ih =>
    have mono := (spend_bounds xs k).1
    simp only [finish,total,ih]
    simp only [spend,List.map_cons,total] at *
    split <;> omega

theorem spend_full (xs : List Row) (k : Nat) (h : ∀ r ∈ xs, r.2 ≤ k) :
    spend xs k = total xs := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    simp only [List.mem_cons,forall_eq_or_imp] at h
    change min k x.2 + spend xs k = x.2 + total xs
    rw [Nat.min_eq_right h.1, ih h.2]

theorem rounds_exact (xs : List Row) (cap : Nat) (bounded : ∀ r ∈ xs, r.2 ≤ maxUint) :
    total (rounds xs cap) = min cap (total xs) := by
  let ok := fun k => decide (spend xs k ≤ cap)
  let k := lastTrue ok 256 0 maxUint
  have zero : spend xs 0 = 0 := by
    induction xs with
    | nil => rfl
    | cons x xs ih =>
      simp only [spend,List.map_cons,total] at *
      simpa using ih (fun r hr => bounded r (by simp [hr]))
  obtain ⟨lo,hi⟩ := boundary ok 256 0 maxUint (by omega)
    (by unfold maxUint; decide) (by simp [ok,zero])
  have le : spend xs k ≤ cap := of_decide_eq_true lo
  change total (finish k (cap - spend xs k) xs) = _
  rw [finish_total,Nat.add_sub_of_le le]
  rcases hi with hit|stop
  · rw [spend_full xs (k+1) (fun r hr => by have := bounded r hr; unfold k; omega)]
  · have more : ¬spend xs (k+1) ≤ cap := of_decide_eq_false stop
    have upper := (spend_bounds xs k).2
    omega

end Janus
