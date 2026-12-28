---------------------------- MODULE Handover ----------------------------
EXTENDS Integers
CONSTANT Fault
\* An initial two-unit entitlement. Each replacement may release another
\* unit or both. The new awards are binding across all later revisions.
VARIABLES now, rev, pending, routed, frozen, total, prior, issued, stale, cutoff, accepted
vars == <<now, rev, pending, routed, frozen, total, prior, issued, stale, cutoff, accepted>>

Init == /\ now = 0 /\ rev = 0 /\ pending = -1 /\ frozen = FALSE
        /\ routed = -1 /\ total = 0 /\ prior = 0 /\ issued = 0 /\ stale = FALSE /\ cutoff = -1 /\ accepted = -1

Tick == /\ now < 4 /\ now' = now + 1
        /\ UNCHANGED <<rev, pending, routed, frozen, total, prior, issued, stale, cutoff, accepted>>
Offer == /\ pending = -1 /\ (total = 0 \/ Fault = "partial") /\ routed = -1 /\ ~frozen
         /\ pending' = rev
         /\ UNCHANGED <<now, rev, routed, frozen, total, prior, issued, stale, cutoff, accepted>>
Discard == /\ pending # -1 /\ pending # rev /\ pending' = -1
           /\ UNCHANGED <<now, rev, routed, frozen, total, prior, issued, stale, cutoff, accepted>>
Route == /\ pending # -1 /\ routed = -1
         /\ ((pending = rev /\ ~frozen) \/ Fault = "stale")
         /\ (now \in 1..2 \/ Fault = "window")
         /\ (total = 0 \/ Fault = "partial")
         /\ (now > cutoff \/ Fault = "prefix")
         /\ accepted' = <<rev,cutoff>>
         /\ routed' = now /\ pending' = -1
         /\ stale' = (frozen \/ pending # rev)
         /\ UNCHANGED <<now, rev, frozen, total, prior, issued, cutoff>>
Close == /\ ~frozen /\ rev < 2 /\ frozen' = TRUE
         /\ UNCHANGED <<now, rev, pending, routed, total, prior, issued, stale, cutoff, accepted>>
Replace(n) ==
    /\ frozen /\ rev < 2
    /\ (n >= total \/ Fault = "rollback")
    /\ (routed = -1 \/ n = 0 \/ Fault = "routed")
    /\ cutoff' = now
    /\ rev' = rev + 1 /\ frozen' = FALSE /\ prior' = total /\ total' = n
    /\ routed' = IF Fault = "erase" THEN -1 ELSE routed
    /\ UNCHANGED <<now, pending, issued, stale, accepted>>
Award == /\ ~frozen /\ rev > 0 /\ issued < 3
         /\ (issued < total \/ (Fault = "sum" /\ issued < total + prior))
         /\ issued' = issued + 1
         /\ UNCHANGED <<now, rev, pending, routed, frozen, total, prior, stale, cutoff, accepted>>
Next == Tick \/ Discard \/ Offer \/ Route \/ Close \/ Award \/ (\E n \in 0..2 : Replace(n))
Spec == Init /\ [][Next]_vars

KeepRoute == [][routed # -1 => UNCHANGED <<routed,accepted>>]_vars
Prefix == IF routed = -1 THEN TRUE ELSE routed > accepted[2]
NoFresh == ~(routed = 2 /\ accepted = <<1,1>> /\ rev = 2)
CurrentHead == ~stale
Window == routed = -1 \/ routed \in 1..2
Binding == routed # -1 => total = 0
Cumulative == prior <= total
Capacity == 2 - total + issued <= 2
NoSecond == ~(rev = 2 /\ prior = 1 /\ total = 2 /\ issued = 2)
NoRace == ~(rev = 2 /\ pending = 0 /\ total = 2 /\ now = 2)
NoCarry == ~(rev = 2 /\ routed = 2 /\ total = 0)
=============================================================================
