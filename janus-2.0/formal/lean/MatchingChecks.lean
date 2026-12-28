import Matching

open Janus

-- Enumerate each ordered adjacency matrix. Repeat it with identical rows
-- labelled as seats of the same group to exercise the blocked-group shortcut.
def main : IO Unit := do
  let mut count := 0
  for n in [:4] do
    for m in [:4] do
      for mask in [:2^(n*m)] do
        for grouped in [false, true] do
          let seats : Seats := (List.range n).map fun i =>
            let people := ((List.range m).filter fun j => mask.testBit (i*m+j)).map toString
            (if grouped then String.intercalate "," people else toString i, people)
          let some optimum := certified seats | throw (IO.userError s!"no certificate {seats}")
          unless optimum.rows == search seats do throw (IO.userError "different assignment")
          count := count + 1
  IO.println s!"{count} certified seat graphs"
