import Core

namespace Janus

-- Each seat is numbered independently, even if its group has many seats.
abbrev Edge := Nat × Addr
abbrev Seats := List (String × List Addr)
inductive Vertex where
  | seat : Nat → Vertex
  | person : Addr → Vertex
  deriving DecidableEq
def graph (ss : Seats) : List Edge :=
  ss.zipIdx.flatMap fun (g,i) => g.2.map fun a => (i,a)

def Valid (edges m : List Edge) : Prop :=
  (∀ e ∈ m, e ∈ edges) ∧ (m.map Prod.fst).Nodup ∧ (m.map Prod.snd).Nodup

def Covers (edges : List Edge) (cover : List Vertex) : Prop :=
  ∀ e ∈ edges, Vertex.seat e.1 ∈ cover ∨ Vertex.person e.2 ∈ cover

def witness (cover : List Vertex) (e : Edge) : Vertex :=
  if Vertex.seat e.1 ∈ cover then Vertex.seat e.1 else Vertex.person e.2

theorem witness_unique {edges m} (h : Valid edges m) (cover) :
    (m.map (witness cover)).Nodup := by
  induction m with
  | nil => exact List.nodup_nil
  | cons e es ih =>
    have f := List.nodup_cons.mp h.2.1
    have g := List.nodup_cons.mp h.2.2
    refine List.nodup_cons.mpr ⟨?_, ih ⟨fun x hx => h.1 x (by simp [hx]), f.2, g.2⟩⟩
    intro bad
    obtain ⟨x,hx,eq⟩ := List.mem_map.mp bad
    have nf : x.1 ≠ e.1 := fun he => f.1 (List.mem_map.mpr ⟨x,hx,he⟩)
    have ng : x.2 ≠ e.2 := fun he => g.1 (List.mem_map.mpr ⟨x,hx,he⟩)
    unfold witness at eq
    split at eq <;> split at eq <;> simp_all

theorem inject_bound {xs ys : List Vertex} (nd : xs.Nodup) (sub : xs ⊆ ys) :
    xs.length ≤ ys.length := by
  induction xs generalizing ys with
  | nil => simp
  | cons x xs ih =>
    have h := List.nodup_cons.mp nd
    have mem : x ∈ ys := sub (by simp)
    have small : xs ⊆ ys.erase x := by
      intro z hz
      have ne : z ≠ x := by intro eq; subst z; exact h.1 hz
      exact (List.mem_erase_of_ne ne).mpr (sub (by simp [hz]))
    have a := ih h.2 small
    rw [List.length_erase_of_mem mem] at a
    have : 0 < ys.length := List.length_pos_of_mem mem
    simp; omega

theorem maximum {edges m : List Edge} {cover} (hc : Covers edges cover)
    (tight : cover.length = m.length) (alt : List Edge) (valid : Valid edges alt) :
    alt.length ≤ m.length := by
  have sub : alt.map (witness cover) ⊆ cover := by
    intro x hx
    obtain ⟨e,he,rfl⟩ := List.mem_map.mp hx
    have h := hc e (valid.1 e he)
    unfold witness
    split <;> simp_all
  have bound := inject_bound (witness_unique valid cover) sub
  simpa [tight] using bound

-- The queue stores the reverse alternating path. Discovery order implements
-- the specified tie rule and every seat is enqueued at most once.
def augment (ss : Seats) (m : List Edge) (root : Nat) : Option (List Edge) := Id.run do
  let mut queue : Array (Nat × List Edge) := #[(root, [])]
  let mut seen := [root]
  for i in [:ss.length] do
    let some (slot,path) := queue[i]? | break
    for a in (ss[slot]?.getD ("",[])).2 do
      let next := (slot,a) :: path
      match m.find? (·.2 == a) with
      | none => return some (next ++ m.filter fun r => !next.any (·.1 == r.1))
      | some (owner,_) =>
        if !seen.contains owner then
          seen := owner :: seen
          queue := queue.push (owner,next)
  return none

def search (ss : Seats) : List Edge := Id.run do
  let mut m := []
  let mut blocked : Option String := none
  for i in [:ss.length] do
    let group := (ss[i]?.getD ("",[])).1
    if blocked == some group then continue
    match augment ss m i with
    | some next => m := next
    | none => blocked := some group
  return m.mergeSort fun a b => a.1 ≤ b.1

-- All unreached seats and all reached people cover every admissible edge.
def coverOf (ss : Seats) (m : List Edge) : List Vertex := Id.run do
  let all := List.range ss.length
  let mut seen := all.filter fun i => !m.any (·.1 == i)
  for _ in [:ss.length] do
    let people := seen.flatMap fun i => (ss[i]?.getD ("",[])).2
    let next := m.filterMap fun (i,a) => if people.contains a then some i else none
    let more := (seen ++ next).eraseDups
    if more.length == seen.length then break
    seen := more
  let people := seen.flatMap fun i => (ss[i]?.getD ("",[])).2
  return (all.filter (!seen.contains ·)).map Vertex.seat ++ people.eraseDups.map Vertex.person

structure Optimum (ss : Seats) where
  rows : List Edge
  valid : Valid (graph ss) rows
  best : ∀ other, Valid (graph ss) other → other.length ≤ rows.length

def certified (ss : Seats) : Option (Optimum ss) :=
  let edges := graph ss
  let m := search ss
  let c := coverOf ss m
  if h : (∀ e ∈ m, e ∈ edges) ∧ (m.map Prod.fst).Nodup ∧ (m.map Prod.snd).Nodup then
    if hc : ∀ e ∈ edges, Vertex.seat e.1 ∈ c ∨ Vertex.person e.2 ∈ c then
      if eq : c.length = m.length then some ⟨m,h,maximum hc eq⟩ else none
    else none
  else none

theorem certified_of_tight (ss : Seats)
    (valid : Valid (graph ss) (search ss))
    (covers : Covers (graph ss) (coverOf ss (search ss)))
    (tight : (coverOf ss (search ss)).length = (search ss).length) :
    ∃ result, certified ss = some result ∧ result.rows = search ss := by
  unfold certified
  dsimp only
  unfold Valid at valid
  unfold Covers at covers
  rw [dif_pos valid, dif_pos covers, dif_pos tight]
  exact ⟨_, rfl, rfl⟩

end Janus
