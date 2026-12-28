import Inventory
import Preparation

def main : IO Unit := do
  let input ← IO.getStdin
  let output ← IO.getStdout
  repeat
    let line ← input.getLine
    if line.isEmpty then break
    let response := match Lean.Json.parse line >>= (fun j =>
        if Janus.has j "capacity" then Janus.accountStock j else Janus.checkedExecute j) with
      | .ok j => j
      | .error e => Lean.Json.mkObj [("error", .str e)]
    output.putStrLn response.compress
