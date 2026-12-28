import Inventory
import Preparation

def main (args : List String) : IO Unit := do
  let handler ← match args with
    | ["stock"] => pure Janus.accountStock
    | ["plan"] => pure Janus.checkedExecute
    | _ => throw (IO.userError "expected plan or stock")
  let input ← IO.getStdin
  let output ← IO.getStdout
  repeat
    let line ← input.getLine
    if line.isEmpty then break
    let response := match Lean.Json.parse line >>= handler with
      | .ok j => j
      | .error e => Lean.Json.mkObj [("error", .str e)]
    output.putStrLn response.compress
