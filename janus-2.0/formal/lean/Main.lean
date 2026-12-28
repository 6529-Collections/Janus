import Engine

def main : IO Unit := do
  let input ← IO.getStdin
  let output ← IO.getStdout
  repeat
    let line ← input.getLine
    if line.isEmpty then break
    let response := match Lean.Json.parse line >>= Janus.execute with
      | .ok j => j
      | .error e => Lean.Json.mkObj [("error", .str e)]
    output.putStrLn response.compress
