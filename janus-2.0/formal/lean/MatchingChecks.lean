import Matching

open Janus

-- Enumerate each ordered adjacency matrix. Repeat it with identical rows
-- labelled as seats of the same group to exercise the blocked-group shortcut.
def main : IO Unit := do
  let mut count := 0
  for n in [:5] do
    for m in [:5] do
      for mask in [:2^(n*m)] do
        for grouped in [false, true] do
          let seats : Seats := (List.range n).map fun i =>
            let people := ((List.range m).filter fun j => mask.testBit (i*m+j)).map toString
            (if grouped then String.intercalate "," people else toString i, people)
          let some optimum := certified seats | throw (IO.userError s!"no certificate {seats}")
          -- Later seats may move an earlier winner but cannot reduce the
          -- number of seats filled in any earlier prefix.
          for k in [1:n] do
            let prefixRows := optimum.rows.filter fun e => e.1 < k
            unless prefixRows.length == (search (seats.take k)).length do
              throw (IO.userError s!"lost earlier priority {seats} {k}")
          count := count + 1
  IO.println s!"{count} certified seat graphs"
