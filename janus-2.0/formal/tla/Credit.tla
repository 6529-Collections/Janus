-------------------------------- MODULE Credit ------------------------------
EXTENDS Naturals, TLC
CONSTANT Fault
\* One prior award. One participant has consumed one of three hours.
\* Preview fixes an award from zero to the adjusted request maximum.
\* A competing use may invalidate the snapshot before activation.
VARIABLES phase, spent, retired, frozen, carry, award, freshUse, gross, used
vars == <<phase, spent, retired, frozen, carry, award, freshUse, gross, used>>
Original == 3
Base == 1
Active == phase \in {"active", "recorded"}
Init ==
    /\ phase = "open" /\ spent = 1 /\ retired = 0 /\ frozen = 0
    /\ carry = FALSE /\ award = 0 /\ freshUse = 0
    /\ gross = 0 /\ used = 0
Spend ==
    /\ phase # "recorded" /\ spent + retired < Original
    /\ spent' = spent + 1
    /\ UNCHANGED <<phase, retired, frozen, carry, award, freshUse, gross, used>>
Preview(c) ==
    /\ phase = "open" /\ phase' = "preview" /\ carry' = c
    /\ frozen' = Original - spent
    /\ award' \in 0..(Base + (IF c THEN frozen' ELSE 0))
    /\ retired' = IF Fault = "early" /\ c THEN frozen' ELSE 0
    /\ UNCHANGED <<spent, freshUse, gross, used>>
Abandon ==
    /\ phase = "preview" /\ phase' = "abandoned"
    /\ UNCHANGED <<spent, retired, frozen, carry, award, freshUse, gross, used>>
Activate ==
    /\ phase = "preview" /\ phase' = "active"
    /\ (frozen = Original - spent \/ Fault = "stale")
    /\ retired' = IF carry \/ Fault = "rank"
                  THEN IF Fault = "clip" THEN (IF award > Base THEN award - Base ELSE 0) ELSE frozen
                  ELSE 0
    /\ UNCHANGED <<spent, frozen, carry, award, freshUse, gross, used>>
Consume ==
    /\ phase = "active" /\ freshUse < award /\ freshUse' = freshUse + 1
    /\ UNCHANGED <<phase, spent, retired, frozen, carry, award, gross, used>>
Record ==
    /\ phase = "active" /\ phase' = "recorded"
    /\ gross' = IF Fault = "shrink" THEN Original - retired ELSE Original
    /\ used' = IF Fault \in {"forget","shrink"} THEN spent ELSE spent + retired
    /\ UNCHANGED <<spent, retired, frozen, carry, award, freshUse>>
Next == Spend \/ Preview(TRUE) \/ Preview(FALSE) \/ Abandon \/ Activate \/ Consume \/ Record
Spec == Init /\ [][Next]_vars

Authorized == (retired > 0) => (Active /\ carry)
Current == (Active /\ carry) => spent + frozen = Original
Closed == (Active /\ carry) => retired = frozen
GrossAward == phase = "recorded" => gross = Original
Outstanding == phase = "recorded" =>
    gross - used + award - freshUse = Original - spent - retired + award - freshUse
NoRepeat == (phase = "recorded" /\ carry) => gross - used = 0

NoClip == ~(phase = "recorded" /\ carry /\ frozen > 0 /\ award = 0)
NoReissue == ~(phase = "recorded" /\ carry /\ award > Base /\ freshUse < award)
NoRace == ~(phase = "abandoned" /\ carry /\ spent + frozen > Original)
NoRank == ~(phase = "recorded" /\ ~carry /\ gross > used)
=============================================================================
