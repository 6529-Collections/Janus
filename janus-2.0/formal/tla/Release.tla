------------------------------- MODULE Release -------------------------------
EXTENDS Integers
CONSTANT Fault
\* One historical row for two tickets. One further unit was already committed.
\* At most one authorized release may affect the row in a replacement.
VARIABLES bound, signed, captured, claimed, disputed, rows, freed, closed, committed, debit
vars == <<bound, signed, captured, claimed, disputed, rows, freed, closed, committed, debit>>

Init ==
    /\ bound \in BOOLEAN /\ signed \in 0..2
    /\ claimed = FALSE /\ disputed = FALSE /\ captured = FALSE
    /\ closed = FALSE /\ rows = 0 /\ freed = 0 /\ committed = 3 /\ debit = 0

Claim ==
    /\ ~captured /\ ~disputed /\ ~claimed /\ claimed' = TRUE
    /\ UNCHANGED <<bound, signed, captured, disputed, rows, freed, closed, committed, debit>>
Dispute ==
    /\ ~closed /\ ~claimed /\ ~disputed /\ disputed' = TRUE
    /\ UNCHANGED <<bound, signed, captured, claimed, rows, freed, closed, committed, debit>>
Capture ==
    /\ ~captured /\ captured' = TRUE
    /\ UNCHANGED <<bound, signed, claimed, disputed, rows, freed, closed, committed, debit>>
Release(n) ==
    /\ (captured \/ Fault = "noCapture") /\ ~closed /\ (rows = 0 \/ (Fault = "twice" /\ rows = 1))
    /\ (~claimed \/ Fault = "claimed") /\ (~disputed \/ Fault = "disputed")
    /\ (n = signed \/ Fault \in {"unsigned", "excess"}) /\ (n <= 2 \/ Fault = "excess")
    /\ rows' = rows + 1 /\ freed' = freed + n
    /\ UNCHANGED <<bound, signed, captured, claimed, disputed, closed, committed, debit>>
Replace ==
    /\ captured /\ ~closed /\ (bound \/ Fault = "undated")
    /\ (rows = 0 \/ ~disputed \/ Fault = "lateDispute")
    /\ closed' = TRUE /\ committed' = 3 - freed
    /\ UNCHANGED <<bound, signed, captured, claimed, disputed, rows, freed, debit>>
Append ==
    /\ closed /\ debit < 3 /\ (debit + committed < 3 \/ Fault = "excessDebit")
    /\ debit' = debit + 1
    /\ UNCHANGED <<bound, signed, captured, claimed, disputed, rows, freed, closed, committed>>
Next == Claim \/ Dispute \/ Capture \/ (\E n \in 1..3 : Release(n)) \/ Replace \/ Append
Spec == Init /\ [][Next]_vars

Captured == rows > 0 => captured
Dated == closed => bound
Authorized == rows = 0 \/ (freed = signed /\ ~claimed /\ (closed => ~disputed))
CheckDispute == [][rows' > rows => ~disputed]_vars
NoPendingDispute == ~(rows > 0 /\ disputed /\ ~closed)
Single == rows <= 1
Quantity == freed \in 0..2
Conserved == closed => (committed + freed = 3 /\ committed + debit <= 3)
NoPartialReuse == ~(closed /\ freed = 1 /\ committed = 2 /\ debit = 1)
NoFullReuse == ~(closed /\ freed = 2 /\ debit = 2)
=============================================================================
