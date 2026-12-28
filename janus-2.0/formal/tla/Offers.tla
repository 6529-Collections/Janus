------------------------------- MODULE Offers -------------------------------
EXTENDS Integers, FiniteSets, TLC
CONSTANT Fault
\* Two pools, one seat each. First pool requires qualification.
\* Candidate 2 is on both lists. Both pools release to 4 at time 2.
VARIABLES now, status, pool, deadline, qualified, acceptedAt, seen, outOfOrder
vars == <<now, status, pool, deadline, qualified, acceptedAt, seen, outOfOrder>>
Persons == 1..4
Pools == 1..2
Live == {"pending","ready","accepted"}
Open == {"pending","ready"}
Occupants(b) == {p \in Persons: pool[p] = b /\ status[p] \in Live}
Fresh(b) == {p \in Persons: status[p] = "new" /\
             (p \in b..(b+1) \/ (p = 4 /\ now >= 2))}
Fillable == {b \in Pools: Occupants(b) = {} /\ Fresh(b) # {}}
First(s) == CHOOSE i \in s: \A j \in s: i <= j
Due == {p \in Persons: status[p] \in Open /\ now >= deadline[p]}
Stable == Due = {} /\ Fillable = {}
Init ==
    /\ now = 0 /\ seen = {} /\ qualified = {} /\ outOfOrder = FALSE
    /\ pool = [p \in Persons |-> 0] /\ status = [p \in Persons |-> "new"]
    /\ deadline = [p \in Persons |-> 0] /\ acceptedAt = [p \in Persons |-> -1]
Offer(b,p) ==
    /\ Due = {} /\ Fresh(b) # {}
    /\ (b \in Fillable \/ Fault = "overbook")
    /\ (Fillable = {} \/ b = First(Fillable) \/ Fault = "overbook")
    /\ p \in Fresh(b) /\ (p = First(Fresh(b)) \/ Fault = "skip")
    /\ outOfOrder' = (outOfOrder \/ \E q \in Fresh(b): q < p)
    /\ status' = [status EXCEPT ![p] = IF b = 1 THEN "pending" ELSE "ready"]
    /\ deadline' = [deadline EXCEPT ![p] = now + 2]
    /\ pool' = [pool EXCEPT ![p] = b] /\ seen' = seen \cup {p}
    /\ UNCHANGED <<now,qualified,acceptedAt>>
Expire ==
    /\ Due # {} /\ status' = [p \in Persons |-> IF p \in Due THEN "expired" ELSE status[p]]
    /\ UNCHANGED <<now,pool,deadline,seen,qualified,acceptedAt,outOfOrder>>
Event(p) ==
    /\ UNCHANGED <<now,pool,deadline,seen,outOfOrder>>
    /\ \/ /\ Stable /\ status[p] = "pending"
          /\ status' = [status EXCEPT ![p] = "ready"]
          /\ qualified' = qualified \cup {p} /\ UNCHANGED acceptedAt
       \/ /\ (Stable \/ (Fault = "late" /\ p \in Due))
          /\ (status[p] = "ready" \/ (Fault = "unverified" /\ status[p] = "pending"))
          /\ status' = [status EXCEPT ![p] = "accepted"]
          /\ acceptedAt' = [acceptedAt EXCEPT ![p] = now] /\ UNCHANGED qualified
       \/ /\ Stable /\ status[p] \in Live
          /\ status' = [status EXCEPT ![p] = IF Fault = "reuse" THEN "new"
                            ELSE IF @ = "accepted" THEN "withdrawn" ELSE "declined"]
          /\ UNCHANGED <<qualified,acceptedAt>>
Tick ==
    /\ Stable /\ now < 5 /\ now' = now + 1
    /\ UNCHANGED <<pool,deadline,status,seen,qualified,acceptedAt,outOfOrder>>
Next == Tick \/ Expire \/ (\E p \in Persons: Event(p) \/ (\E b \in Pools: Offer(b,p)))
Spec == Init /\ [][Next]_vars
Capacity == \A b \in Pools: Cardinality(Occupants(b)) <= 1
TimelyOffer == \A p \in Persons: acceptedAt[p] < deadline[p]
Condition == \A p \in Persons: (pool[p] = 1 /\ status[p] = "accepted") => p \in qualified
Once == \A p \in seen: status[p] # "new"
Order == ~outOfOrder
Fallback == pool[4] # 0 => deadline[4] >= 4
NoPromotion == ~(status[2] = "withdrawn" /\ status[3] = "accepted" /\ pool[3] = 2)
NoFallback == ~(status[4] = "accepted" /\ status[1] = "expired")
=============================================================================
