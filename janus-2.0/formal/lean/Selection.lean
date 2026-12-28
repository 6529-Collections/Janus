import Lean
import Distribution
import Matching

namespace Janus
open Lean
abbrev J := Json
abbrev Run := Except String
abbrev Values := List (Addr × Int)
abbrev Names := List Addr

def field (j : J) (k : String) := j.getObjValD k
def str (j : J) := j.getStr?.toOption.getD ""
def text (j : J) (k : String) := str (field j k)
def has (j : J) (k : String) := (j.getObjVal? k).isOk
def items (j : J) := (j.getArr?.toOption.getD #[]).toList
def rows (j : J) (k : String) := items (field j k)
def names (j : J) (k : String) := (rows j k).map str
def num (j : J) (k : String) (fallback : Nat := 0) :=
  (text j k).toNat?.getD fallback
def signed (j : J) (k : String) (fallback : Int := 0) :=
  (text j k).toInt?.getD fallback
def yes (j : J) (k : String) := (field j k).getBool?.toOption.getD false
def ensure (b : Bool) (e : String) : Run Unit :=
  if b then .ok () else .error e

def pick : List Row → Nat → Option Addr
  | [], _ => none
  | (a,w)::xs, n => if n < w then some a else pick xs (n-w)

-- Rejection sampling consumes an explicit finite stream. Exhaustion signals
-- that the host must supply more samples. It cannot produce a partial award.
def draw : List Nat → Nat → List Row → Option Names
  | _, 0, _ => some []
  | [], _+1, _ => none
  | x::rest, n+1, xs =>
    let w := total xs
    if x ≥ (2^256 / w) * w then draw rest (n+1) xs else
    match pick xs (x % w) with
    | none => none
    | some a => (draw rest n (xs.filter fun r => r.1 != a)).map (a :: ·)

theorem pick_mem {xs n a} (h : pick xs n = some a) : a ∈ xs.map Prod.fst := by
  induction xs generalizing n with
  | nil => contradiction
  | cons r rs ih =>
    simp only [pick] at h
    split at h
    · cases h; simp
    · exact List.mem_cons_of_mem _ (ih h)

theorem draw_valid {samples n xs winners} (ok : draw samples n xs = some winners) :
    winners.Nodup ∧ winners ⊆ xs.map Prod.fst ∧ winners.length = n := by
  induction samples generalizing n xs winners with
  | nil =>
    cases n with
    | zero => cases ok; simp
    | succ => contradiction
  | cons x rest ih =>
    cases n with
    | zero => cases ok; simp
    | succ n =>
      simp only [draw] at ok
      split at ok
      · exact ih ok
      · split at ok
        · contradiction
        next a picked =>
          obtain ⟨ys,success,rfl⟩ := Option.map_eq_some_iff.mp ok
          obtain ⟨nd,sub,len⟩ := ih success
          refine ⟨List.nodup_cons.mpr ⟨?_,nd⟩,?_,by simp [len]⟩
          · intro ha
            obtain ⟨r,hr,eq⟩ := List.mem_map.mp (sub ha)
            simp [eq] at hr
          · intro v hv
            rcases List.mem_cons.mp hv with h|h
            · subst v; exact pick_mem picked
            · obtain ⟨r,hr,eq⟩ := List.mem_map.mp (sub h)
              exact List.mem_map.mpr ⟨r,(List.mem_filter.mp hr).1,eq⟩

-- A full interval of residues gives each address its total weight.
theorem pick_weight (xs : List Row) (a : Addr) :
    (List.range (total xs)).countP (fun i => pick xs i == some a) = balance a xs := by
  induction xs with
  | nil => simp [total,balance]
  | cons r rs ih =>
    rw [total,List.range_add,List.countP_append,List.countP_map,balance]
    congr 1
    · by_cases eq : r.1 = a
      · rw [if_pos eq]
        refine Eq.trans ?_ (List.length_range (n := r.2))
        apply List.countP_eq_length.mpr
        intro i hi
        simp [pick,List.mem_range.mp hi,eq]
      · rw [if_neg eq,List.countP_eq_zero]
        intro i hi
        simp [pick,List.mem_range.mp hi,eq]
    · simpa [Function.comp_def,pick,Nat.not_lt_of_ge (Nat.le_add_right _ _)] using ih

-- Count accepted values for one selection, independently of the sample source.
theorem pick_blocks (xs : List Row) (a : Addr) (blocks : Nat) :
    (List.range (blocks * total xs)).countP
        (fun i => pick xs (i % total xs) == some a) = blocks * balance a xs := by
  induction blocks with
  | zero => simp
  | succ n ih =>
    rw [Nat.succ_mul,Nat.succ_mul,List.range_add,List.countP_append,ih,List.countP_map]
    congr 1
    rw [← pick_weight,List.countP_eq_length_filter,List.countP_eq_length_filter]
    apply congrArg List.length
    apply List.filter_congr
    intro i hi
    simp [Nat.mod_eq_of_lt (List.mem_range.mp hi)]

theorem draw_weight (xs : List Row) (a : Addr) :
    (List.range ((2^256 / total xs) * total xs)).countP
        (fun i => pick xs (i % total xs) == some a) = (2^256 / total xs) * balance a xs :=
  pick_blocks _ _ _

structure Table where
  key : String
  members : Names
  values : Values := []
  entrants : Names := []
  scale : Nat := 0
  pool : List J := []
  start : Nat := 0
  stop : Nat := 0
  deriving Inhabited

abbrev Tables := List Table
def tab (ts : Tables) (k : String) := (ts.find? (·.key == k)).getD default
def lookup (ts : Tables) (k a : String) : Option Int :=
  ((tab ts k).values.find? (·.1 == a)).map Prod.snd
def value (ts : Tables) (k a : String) : Int := (lookup ts k a).getD 0
def byAddr (ns : Names) := ns.mergeSort (· ≤ ·)

def amount (v : String) (xs : Values) : Int :=
  xs.foldl (fun t r => if r.1 == v then t + r.2 else t) 0

def mapping (j : J) (v : Addr) : Addr := (field j v).getStr?.toOption.getD v

def initial (i : J) : Table := Id.run do
  let base : Table := {
    key := text i "id", members := names i "members",
    values := (rows i "values").map (fun r => (text r "a",signed r "n")),
    scale := num i "scale", pool := rows i "pool", start := num i "start", stop := num i "end" }
  if !has i "awards" then return base
  let past := mapping (field i "past")
  let binding := if has i "calendar" then some (mapping (field i "calendar")) else none
  let later := mapping (field i "successor")
  let awards := credit past binding later ((rows i "awards").map fun r => (text r "recipient",num r "amount"))
  let winners := byAddr (unique (awards.map Prod.fst))
  return { base with
           members := winners, values := winners.map fun a => (a,Int.ofNat (balance a awards)),
           entrants := unique ((names i "entrants").map (later ∘ attribution past binding)) }

def calculate (ts : Tables) (s : J) (ns : Names) : Run Values := do
  let args := rows s "args"
  for j in args do
    if has j "input" && !has j "missing" then
      ensure (ns.all fun a => (lookup ts (text j "input") a).isSome) "E_MISSING"
  let column := fun (a : Addr) (r : J) =>
    if has r "input" then value ts (text r "input") a else signed r "constant"
  let vs := ns.map fun a => column a (args.headD .null)
  ns.mapM fun a => do
    let vals := args.map (column a)
    let x := vals[0]?.getD 0
    let y := vals[1]?.getD 0
    let z := vals[2]?.getD 0
    let v : Int ← match text s "fn" with
      | "add" => pure (vals.foldl (· + ·) 0)
      | "sub" => pure (x-y)
      | "mul" => pure (vals.foldl (· * ·) 1)
      | "div" => do ensure (y > 0) "E_DOMAIN"; pure (x / y)
      | "min" => pure (vals.min?.getD 0)
      | "max" => pure (vals.max?.getD 0)
      | "sqrt" => do
        ensure (x ≥ 0) "E_DOMAIN"
        pure (Int.ofNat (lastTrue (fun k => k*k ≤ x.toNat) 256 0 maxUint))
      | "clamp" => do ensure (y ≤ z) "E_DOMAIN"; pure (max y (min x z))
      | "percentile" => do
        let lower := vs.countP (· < x)
        let ties := vs.countP (· == x)
        pure (if ns.length == 1 then 10000 else Int.ofNat (5000 * (2*lower + ties - 1) / (ns.length-1)))
      | _ => throw "unknown calculation"
    return (a,v)

def measure (s : J) (t : Table) : Values := Id.run do
  let ids := names s "tokenIds"
  let metric := text s "metric"
  let holdings := t.pool.filter fun r => ids.isEmpty || ids.contains (text r "token")
  let mut out := []
  for a in byAddr (unique (holdings.map (text · "a"))) do
    let owned := holdings.filter (fun r => text r "a" == a)
    let tokens := unique (owned.map (text · "token"))
    if (yes s "requireAll" || metric == "sets") && tokens.length != ids.length then continue
    let counts := tokens.map fun k =>
      owned.foldl (fun acc r => if text r "token" == k then acc + num r "n" else acc) 0
    let count := if metric == "sets" then counts.min?.getD 0 else
      if metric == "copies" then counts.sum else tokens.length
    out := (a,Int.ofNat count) :: out
  return out.reverse

-- Seconds already held and the uninterrupted suffix are accumulated
-- separately. A dip at a zero-length interval still breaks the suffix.
structure Window (opening : Nat) where
  atTime : Nat
  continuous : Nat
  duration : Nat
  valid : continuous ≤ duration ∧ duration ≤ atTime - opening

def advance {opening} (w : Window opening) (t : Nat) (before after : Bool)
    (h : w.atTime ≤ t) (start : opening ≤ w.atTime) : Window opening :=
  let elapsed := t - w.atTime
  let held := w.duration + if before then elapsed else 0
  let suffix := if before && after then w.continuous + elapsed else 0
  ⟨t,suffix,held,by
    have := w.valid
    dsimp [elapsed,held,suffix]
    cases before <;> cases after <;> simp <;> omega⟩

theorem time_bounds {opening} (w : Window opening) :
    w.continuous ≤ w.duration ∧ w.duration ≤ w.atTime - opening := w.valid

def tick {opening} (w : Window opening) (t : Nat) (before after : Bool) :
    Run (Window opening) :=
  if h : w.atTime ≤ t ∧ opening ≤ w.atTime then
    .ok (advance w t before after h.1 h.2)
  else .error "E_TIMELINE"

theorem tick_bounds {opening t before after} {w next : Window opening}
    (h : tick w t before after = .ok next) :
    next.continuous ≤ next.duration ∧ next.duration ≤ t - opening := by
  unfold tick at h
  split at h
  · cases h; exact time_bounds _
  · contradiction

def history (s : J) (t : Table) : Run Values := do
  let mut out := []
  let minimum := num s "threshold" 1
  for a in byAddr (unique (t.pool.map (text · "a"))) do
    let wallets := t.pool.filter (fun r => text r "a" == a)
    let mut bal := (wallets.map (num · "opening" 0)).sum
    let mut events : List ((Nat × Nat) × Int) := []
    for w in wallets do
      let mut old := num w "opening"
      for c in rows w "changes" do
        let fresh := num c "value"
        events := ((num c "at",num c "index"),Int.ofNat fresh - old) :: events
        old := fresh
    let mut low := bal
    let mut high := bal
    let mut clock : Window t.start := ⟨t.start,0,0,by omega⟩
    let mut area := 0
    let times := (events.map Prod.fst).eraseDups.mergeSort fun p q => p.1 < q.1 || (p.1 == q.1 && p.2 ≤ q.2)
    for pos in times do
      let delta := events.foldl (fun acc e => if e.1 == pos then acc + e.2 else acc) 0
      let elapsed := pos.1-clock.atTime
      area := area + elapsed*bal
      let newBal := (Int.ofNat bal + delta).toNat
      clock ← tick clock pos.1 (bal ≥ minimum) (newBal ≥ minimum)
      bal := newBal
      low := min low bal
      high := max high bal
    ensure (high ≤ maxUint) "E_OVERFLOW"
    let tail := t.stop-clock.atTime
    let final ← tick clock t.stop (bal ≥ minimum) (bal ≥ minimum)
    let n ← match text s "metric" with
      | "min" => pure low
      | "max" => pure high
      | "average" => pure ((area+tail*bal)/(t.stop-t.start))
      | "duration" => pure final.duration
      | "continuous" => pure final.continuous
      | _ => throw "unknown metric"
    out := (a,Int.ofNat n) :: out
  return out.reverse
end Janus
