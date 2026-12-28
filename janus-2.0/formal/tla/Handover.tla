---------------------------- MODULE Handover ----------------------------
EXTENDS Integers
CONSTANT Fault
\* An initial two-unit entitlement. Each replacement may release another
\* unit or both. The new awards are binding across all later revisions.
VARIABLES now, rev, pending, routed, frozen, total, prior, issued, stale
vars == <<now, rev, pending, routed, frozen, total, prior, issued, stale>>

Init == /\ now = 0 /\ rev = 0 /\ pending = -1 /\ frozen = FALSE
        /\ routed = -1 /\ total = 0 /\ prior = 0 /\ issued = 0 /\ stale = FALSE

Tick == /\ now < 4 /\ now' = now + 1
        /\ UNCHANGED <<rev, pending, routed, frozen, total, prior, issued, stale>>
Offer == /\ pending = -1 /\ rev = 0 /\ routed = -1 /\ ~frozen
         /\ pending' = rev
         /\ UNCHANGED <<now, rev, routed, frozen, total, prior, issued, stale>>
Route == /\ pending # -1 /\ routed = -1
         /\ ((pending = rev /\ ~frozen) \/ Fault = "stale")
         /\ (now \in 1..2 \/ Fault = "window")
         /\ routed' = now /\ pending' = -1
         /\ stale' = (frozen \/ pending # rev)
         /\ UNCHANGED <<now, rev, frozen, total, prior, issued>>
Close == /\ ~frozen /\ rev < 2 /\ frozen' = TRUE
         /\ UNCHANGED <<now, rev, pending, routed, total, prior, issued, stale>>
Replace(n) ==
    /\ frozen /\ rev < 2
    /\ (n >= total \/ Fault = "rollback")
    /\ (routed = -1 \/ n = 0 \/ Fault = "routed")
    /\ rev' = rev + 1 /\ frozen' = FALSE /\ prior' = total /\ total' = n
    /\ UNCHANGED <<now, pending, routed, issued, stale>>
Award == /\ ~frozen /\ rev > 0 /\ issued < 3
         /\ (issued < total \/ (Fault = "sum" /\ issued < total + prior))
         /\ issued' = issued + 1
         /\ UNCHANGED <<now, rev, pending, routed, frozen, total, prior, stale>>
Next == Tick \/ Offer \/ Route \/ Close \/ Award \/ (\E n \in 0..2 : Replace(n))
Spec == Init /\ [][Next]_vars

CurrentHead == ~stale
Window == routed = -1 \/ routed \in 1..2
Binding == routed # -1 => total = 0
Cumulative == prior <= total
Capacity == 2 - total + issued <= 2
NoSecond == ~(rev = 2 /\ prior = 1 /\ total = 2 /\ issued = 2)
NoRace == ~(rev = 2 /\ pending = 0 /\ total = 2 /\ now = 2)
NoCarry == ~(rev = 2 /\ routed = 2 /\ total = 0)
=============================================================================
