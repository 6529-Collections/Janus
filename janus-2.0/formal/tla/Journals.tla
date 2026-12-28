------------------------------ MODULE Journals ------------------------------
EXTENDS Naturals, Sequences
CONSTANT Fault
VARIABLES heads, captured, closed, approved, accepted, raced
vars == <<heads, captured, closed, approved, accepted, raced>>
J == {1, 2}
Blank == [j \in J |-> <<0>>]
Init == /\ heads = [j \in J |-> <<>>] /\ captured = Blank
        /\ closed = FALSE /\ approved = Blank /\ accepted = Blank /\ raced = {}

\* Model two event identities. Before close, a different branch can become authoritative.
Write(j, event) ==
    /\ (~closed \/ Fault = "lateWrite") /\ Len(heads[j]) < 2
    /\ heads' = [heads EXCEPT ![j] = Append(@, event)]
    /\ raced' = IF captured[3-j] # <<0>> /\ captured[j] = <<0>> THEN raced \cup {j} ELSE raced
    /\ UNCHANGED <<captured, closed, approved, accepted>>

Fork(j) ==
    /\ ~closed /\ Len(heads[j]) > 0
    /\ heads' = [heads EXCEPT ![j][Len(heads[j])] = 3 - @]
    /\ UNCHANGED <<captured, closed, approved, accepted, raced>>

Capture(j) ==
    /\ approved = Blank /\ captured[j] # heads[j]
    /\ captured' = [captured EXCEPT ![j] = heads[j]]
    /\ UNCHANGED <<heads, closed, approved, accepted, raced>>

Close ==
    /\ ~closed /\ closed' = TRUE
    /\ UNCHANGED <<heads, captured, approved, accepted, raced>>

Approve ==
    /\ closed /\ approved = Blank
    /\ \A j \in J : captured[j] # <<0>> \/ (Fault = "missing" /\ j = 2)
    /\ approved' = captured
    /\ UNCHANGED <<heads, captured, closed, accepted, raced>>

Refresh ==
    /\ closed /\ approved # Blank /\ approved # heads /\ accepted = Blank
    /\ approved' = Blank
    /\ UNCHANGED <<heads, captured, closed, accepted, raced>>

Accept ==
    /\ approved # Blank /\ accepted = Blank
    /\ \A j \in J : heads[j] = approved[j] \/ (Fault = "oneHead" /\ j = 2)
                     \/ (Fault = "lengthOnly" /\ Len(approved[j]) = Len(heads[j]))
    /\ accepted' = IF Fault = "swapped" THEN [j \in J |-> approved[3-j]] ELSE approved
    /\ UNCHANGED <<heads, captured, closed, approved, raced>>

Next == Close \/ Approve \/ Refresh \/ Accept \/ (\E j \in J : Capture(j) \/ Fork(j) \/ (\E e \in J : Write(j, e)))
Spec == Init /\ [][Next]_vars

Complete == approved # Blank => closed /\ \A j \in J : approved[j] # <<0>>
Current == accepted # Blank => closed /\ accepted = heads
Bound == accepted # Blank => accepted = approved
NoInterleaving == ~(raced # {} /\ accepted # Blank)
NoStale == ~(approved # Blank /\ approved # heads /\ accepted = Blank)
NoBoth == ~(Len(accepted[1]) = 2 /\ Len(accepted[2]) = 2)
NoFork == ~(approved # Blank /\ approved # heads /\ ~ENABLED Accept
            /\ \A j \in J : Len(heads[j]) = Len(approved[j]))
=============================================================================
