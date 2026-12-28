import Engine

namespace Janus

-- The adapter validates the calendar and supplies changes in position order.
def effective (cut event : J) : Bool :=
  decide (num event "at" < num cut "at" ∨
         (num event "at" = num cut "at" ∧ num event "index" ≤ num cut "index"))

def subjectAt (cut : J) (opening : Addr) (events : List J) : Addr :=
  events.foldl (fun a e => if effective cut e then text e "subject" else a) opening

theorem later_ignored (cut opening xs ys)
    (future : ∀ e ∈ ys, effective cut e = false) :
    subjectAt cut opening (xs ++ ys) = subjectAt cut opening xs := by
  unfold subjectAt
  rw [List.foldl_append]
  generalize List.foldl _ _ xs = start
  induction ys with
  | nil => rfl
  | cons e es ih =>
    simp only [List.foldl_cons, future e (by simp), Bool.false_eq_true, ↓reduceIte]
    exact ih (fun a h => future a (by simp [h]))

theorem last_effective (cut opening xs e ys)
    (now : effective cut e = true) (future : ∀ a ∈ ys, effective cut a = false) :
    subjectAt cut opening (xs ++ [e] ++ ys) = text e "subject" := by
  rw [later_ignored _ _ _ _ future]
  simp [subjectAt, List.foldl_append, now]

def calendarAgrees (t : J) : Bool :=
  if has t "calendar" then
    (has t "bindings" && has t "position" && has t "changesByWallet" &&
      (rows t "awards").all (fun r => (names t "entrants").contains (text r "recipient"))) &&
    (names t "entrants").all fun a =>
    let row := field (field t "changesByWallet") a
    has (field t "changesByWallet") a && has (field t "calendar") a &&
      mapping (field t "calendar") a ==
        subjectAt (field t "position") (text row "openingSubject") (rows row "changes")
  else
    !(has t "bindings" || has t "position" || has t "changesByWallet")

def checkedExecute (j : J) : Run J :=
  if (rows j "tables").all calendarAgrees then execute j
  else .error "adapter calendar mismatch"

theorem checked_execution {j out} (ok : checkedExecute j = .ok out) :
    execute j = .ok out ∧ ∀ t ∈ rows j "tables", calendarAgrees t = true := by
  unfold checkedExecute at ok
  split at ok
  next h => exact ⟨ok, List.all_eq_true.mp h⟩
  · contradiction

theorem calendar_owner {t a} (valid : calendarAgrees t = true)
    (dated : has t "calendar" = true) (member : a ∈ names t "entrants") :
    let row := field (field t "changesByWallet") a
    mapping (field t "calendar") a =
      subjectAt (field t "position") (text row "openingSubject") (rows row "changes") := by
  simp only [calendarAgrees, dated, if_true] at valid
  have h := List.all_eq_true.mp (Bool.and_eq_true_iff.mp valid).2 a member
  exact eq_of_beq (Bool.and_eq_true_iff.mp h).2

def owner (t : J) (a : Addr) :=
  mapping (field t "successor")
    (if has t "calendar" then mapping (field t "calendar") a else mapping (field t "past") a)

theorem record_entrants {t} (record : has t "awards" = true) (v : Addr) :
    v ∈ (initial t).entrants ↔ ∃ a ∈ names t "entrants", owner t a = v := by
  cases h : has t "calendar" <;>
    simp [initial, record, h, attribution, owner, unique_mem, Function.comp_def]

theorem record_awards {t} (record : has t "awards" = true) (v : Addr) :
    v ∈ (initial t).members ↔
      ∃ r ∈ rows t "awards", owner t (text r "recipient") = v := by
  cases h : has t "calendar" <;>
    simp [initial, record, h, attribution, owner, byAddr, unique_mem, credit, relabel, Function.comp_def]

end Janus
