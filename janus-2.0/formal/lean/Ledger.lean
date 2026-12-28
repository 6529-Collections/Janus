import Core

namespace Janus

def keys (xs : List Addr) := (unique xs).mergeSort (· ≤ ·)

theorem keys_once (xs) : (keys xs).Nodup :=
  (List.mergeSort_perm _ _).nodup_iff.mpr (unique_once xs)

theorem keys_mem (x xs) : x ∈ keys xs ↔ x ∈ xs := by
  exact (List.mergeSort_perm _ _).mem_iff.trans (unique_mem x xs)

def sums (ns : List Addr) (xs : List Row) :=
  ns.map fun a => (a,balance a xs)

theorem sums_one (ns : List Addr) (nd : ns.Nodup) (r : Row) (xs : List Row) :
    total (sums ns (r::xs)) =
    (if r.1 ∈ ns then r.2 else 0) + total (sums ns xs) := by
  induction ns with
  | nil => simp [sums,total]
  | cons a ns ih =>
    obtain ⟨absent,rest⟩ := List.nodup_cons.mp nd
    change balance a (r::xs) + total (sums ns (r::xs)) =
      _ + (balance a xs + total (sums ns xs))
    rw [ih rest, balance]
    by_cases h : r.1 = a
    · simp [h,absent,Nat.add_assoc]
    · simp only [h, List.mem_cons, false_or, if_false]; omega

theorem sums_total (ns : List Addr) (nd : ns.Nodup) (xs : List Row)
    (incl : xs.map Prod.fst ⊆ ns) : total (sums ns xs) = total xs := by
  induction xs with
  | nil =>
    clear incl nd
    induction ns with
    | nil => rfl
    | cons a ns ih =>
      change balance a [] + total (sums ns []) = _
      simp [balance,ih]
  | cons r rs ih =>
    rw [sums_one _ nd, if_pos (incl (by simp)), ih (fun x hx => incl (by simp [hx]))]
    rfl

def positive (xs : List Row) := xs.filter (·.2 > 0)
def mergeRows (xs : List Row) := positive (sums (keys (xs.map Prod.fst)) xs)

theorem positive_total (xs) : total (positive xs) = total xs := by
  induction xs with
  | nil => rfl
  | cons r rs ih =>
    simp only [positive,List.filter_cons, decide_eq_true_eq] at *
    split <;> simp only [total,ih] <;> omega

theorem merge_total (xs) : total (mergeRows xs) = total xs := by
  unfold mergeRows
  rw [positive_total, sums_total _ (keys_once _)]
  exact fun x hx => (keys_mem x _).mpr hx

def entries (p : String) (bs : List Batch) := flatten (bs.filter (·.phase == p))
def ledger (bs : List Batch) :=
  (keys (bs.map Batch.phase)).flatMap fun p =>
    (mergeRows (entries p bs)).map fun r => (p,r)

def byPhase (bs : List Batch) := bs.map fun b => (b.phase,total b.rows)

theorem phase_sum (p bs) : total (entries p bs) = balance p (byPhase bs) := by
  induction bs with
  | nil => rfl
  | cons b bs ih =>
    by_cases h : b.phase = p
    · simp [entries,flatten,byPhase,h,total_append,balance] at *; exact ih
    · simp [entries,flatten,byPhase,h,balance] at *; exact ih

theorem ledger_total (bs) : total ((ledger bs).map Prod.snd) = total (flatten bs) := by
  have aux (ns : List Addr) :
      total ((ns.flatMap fun p => (mergeRows (entries p bs)).map fun r => (p,r)).map Prod.snd) =
      total (sums ns (byPhase bs)) := by
    induction ns with
    | nil => rfl
    | cons a ns ih =>
      simp only [List.flatMap_cons,List.map_append,total_append,List.map_map,
        Function.comp_def,List.map_id_fun',id_eq,merge_total,phase_sum] at *
      change _ = balance a (byPhase bs) + total (sums ns (byPhase bs))
      rw [ih]
  unfold ledger
  rw [aux,sums_total _ (keys_once _)]
  · clear aux
    induction bs with
    | nil => rfl
    | cons b bs ih =>
      change total b.rows + total (byPhase bs) = total (b.rows ++ flatten bs)
      rw [total_append,ih]
  · intro x hx
    apply (keys_mem _ _).mpr
    simpa [byPhase,Function.comp_def] using hx

theorem positive_balance (a xs) : balance a (positive xs) = balance a xs := by
  induction xs with
  | nil => rfl
  | cons r rs ih =>
    simp only [positive,List.filter_cons,decide_eq_true_eq] at *
    split
    · simp only [balance,ih]
    next h => simp only [balance,ih,show r.2 = 0 by omega,ite_self,Nat.zero_add]

theorem sums_balance (a : Addr) (ns : List Addr) (xs : List Row) (nd : ns.Nodup) :
    balance a (sums ns xs) = if a ∈ ns then balance a xs else 0 := by
  induction ns with
  | nil => simp [sums,balance]
  | cons b ns ih =>
    obtain ⟨absent,rest⟩ := List.nodup_cons.mp nd
    change (if b = a then balance b xs else 0) + balance a (sums ns xs) = _
    rw [ih rest]
    by_cases eq : b = a
    · subst b; simp [absent]
    · simp [eq,Ne.symm eq]

theorem merge_balance (a xs) : balance a (mergeRows xs) = balance a xs := by
  unfold mergeRows
  rw [positive_balance,sums_balance _ _ _ (keys_once _)]
  simp only [keys_mem]
  split
  · rfl
  next h => exact (balance_nonmember _ _ h).symm

def personal (a : Addr) (bs : List Batch) :=
  bs.map fun b => (b.phase,balance a b.rows)

theorem phase_balance (p a bs) : balance a (entries p bs) = balance p (personal a bs) := by
  induction bs with
  | nil => rfl
  | cons b bs ih =>
    by_cases h : b.phase = p
    · simp [entries,flatten,personal,h,balance_append,balance] at *; exact ih
    · simp [entries,flatten,personal,h,balance] at *; exact ih

theorem ledger_balance (a bs) :
    balance a ((ledger bs).map Prod.snd) = balance a (flatten bs) := by
  have aux (ns : List Addr) :
      balance a ((ns.flatMap fun p => (mergeRows (entries p bs)).map fun r => (p,r)).map Prod.snd) =
      total (sums ns (personal a bs)) := by
    induction ns with
    | nil => rfl
    | cons p ns ih =>
      simp only [List.flatMap_cons,List.map_append,balance_append,List.map_map,
        Function.comp_def,List.map_id_fun',id_eq,merge_balance,phase_balance] at *
      change _ = balance p (personal a bs) + total (sums ns (personal a bs))
      rw [ih]
  unfold ledger
  rw [aux,sums_total _ (keys_once _)]
  · clear aux
    induction bs with
    | nil => rfl
    | cons b bs ih =>
      change balance a b.rows + total (personal a bs) = balance a (b.rows ++ flatten bs)
      rw [balance_append,ih]
  · intro x hx
    apply (keys_mem _ _).mpr
    simpa [personal,Function.comp_def] using hx

-- Project the final ledger onto one phase, including an absent phase.
def phaseRows (p : String) (out : List (String × Row)) :=
  (out.filter (fun x => x.1 == p)).map Prod.snd

theorem ledger_phase_rows (p : String) (bs : List Batch) :
    phaseRows p (ledger bs) = mergeRows (entries p bs) := by
  have aux (ns : List Addr) (nd : ns.Nodup) :
      phaseRows p (ns.flatMap fun k => (mergeRows (entries k bs)).map fun r => (k,r)) =
      if p ∈ ns then mergeRows (entries p bs) else [] := by
    induction ns with
    | nil => simp [phaseRows]
    | cons a ns ih =>
      obtain ⟨absent,rest⟩ := List.nodup_cons.mp nd
      rw [List.flatMap_cons]
      have app (x y) : phaseRows p (x ++ y) = phaseRows p x ++ phaseRows p y := by
        simp [phaseRows]
      rw [app,ih rest]
      by_cases eq : a = p
      · subst a
        simp [phaseRows,List.filter_map,absent,Function.comp_def]
      · simp [phaseRows,List.filter_map,eq,Ne.symm eq,Function.comp_def]
  unfold ledger
  rw [aux _ (keys_once _)]
  simp only [keys_mem]
  split
  · rfl
  next h =>
    have empty : bs.filter (·.phase == p) = [] := by
      apply List.filter_eq_nil_iff.mpr
      intro b hb
      simp only [beq_iff_eq]
      intro e
      exact h (List.mem_map.mpr ⟨b,hb,e⟩)
    rw [entries,empty]
    simp [mergeRows,flatten,positive,sums,keys,unique]

theorem ledger_phase_balance (p a bs) :
    balance a (phaseRows p (ledger bs)) = balance a (entries p bs) := by
  rw [ledger_phase_rows,merge_balance]

theorem ledger_phase_unique (p bs) :
    ((phaseRows p (ledger bs)).map Prod.fst).Nodup := by
  rw [ledger_phase_rows,mergeRows,positive]
  apply List.Nodup.sublist (List.filter_sublist.map Prod.fst)
  simpa [sums,Function.comp_def] using keys_once ((entries p bs).map Prod.fst)

end Janus
