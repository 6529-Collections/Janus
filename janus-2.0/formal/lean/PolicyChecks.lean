import Policy
open Janus

def main : IO Unit := do
  let stream ← IO.getStdin
  let mut count := 0
  repeat
    let line ← stream.getLine
    if line.isEmpty then break
    let some values := (line.trim.splitOn " ").mapM String.toNat?
      | throw (IO.userError "invalid certificate")
    let n :: r :: ranks := values | throw (IO.userError "short certificate")
    unless rejectionValid ⟨n,r,ranks⟩ do
      throw (IO.userError "blocking pair")
    count := count + 1
  IO.println s!"{count} rejected preference certificates"
