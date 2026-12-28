------------------------------ MODULE Journals ------------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES heads, captured, closed, approved, accepted, raced
vars == <<heads, captured, closed, approved, accepted, raced>>
J == {1, 2}
Blank == [j \in J |-> 3]
Init == /\ heads = [j \in J |-> 0] /\ captured = Blank
        /\ closed = FALSE /\ approved = Blank /\ accepted = Blank /\ raced = {}

\* One authority serializes appends. Each count names a unique prefix.
Append(j) ==
    /\ (~closed \/ Fault = "lateWrite") /\ heads[j] < 2
    /\ heads' = [heads EXCEPT ![j] = @ + 1]
    /\ raced' = IF captured[3-j] # 3 /\ captured[j] = 3 THEN raced \cup {j} ELSE raced
    /\ UNCHANGED <<captured, closed, approved, accepted>>

Capture(j) ==
    /\ approved = Blank /\ captured[j] # heads[j]
    /\ captured' = [captured EXCEPT ![j] = heads[j]]
    /\ UNCHANGED <<heads, closed, approved, accepted, raced>>

Close ==
    /\ ~closed /\ closed' = TRUE
    /\ UNCHANGED <<heads, captured, approved, accepted, raced>>

Approve ==
    /\ closed /\ approved = Blank
    /\ \A j \in J : captured[j] # 3 \/ (Fault = "missing" /\ j = 2)
    /\ approved' = captured
    /\ UNCHANGED <<heads, captured, closed, accepted, raced>>

Refresh ==
    /\ closed /\ approved # Blank /\ approved # heads /\ accepted = Blank
    /\ approved' = Blank
    /\ UNCHANGED <<heads, captured, closed, accepted, raced>>

Accept ==
    /\ approved # Blank /\ accepted = Blank
    /\ \A j \in J : heads[j] = approved[j] \/ (Fault = "oneHead" /\ j = 2)
    /\ accepted' = IF Fault = "swapped" THEN [j \in J |-> approved[3-j]] ELSE approved
    /\ UNCHANGED <<heads, captured, closed, approved, raced>>

Next == Close \/ Approve \/ Refresh \/ Accept \/ (\E j \in J : Append(j) \/ Capture(j))
Spec == Init /\ [][Next]_vars

Complete == approved # Blank => closed /\ \A j \in J : approved[j] \in 0..2
Current == accepted # Blank => closed /\ accepted = heads
Bound == accepted # Blank => accepted = approved
NoInterleaving == ~(raced # {} /\ accepted # Blank)
NoStale == ~(approved # Blank /\ approved # heads /\ accepted = Blank)
NoBoth == ~(accepted[1] = 2 /\ accepted[2] = 2)
=============================================================================
