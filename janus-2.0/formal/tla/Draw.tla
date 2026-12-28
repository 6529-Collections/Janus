------------------------------- MODULE Draw -------------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES cutoff, publication, first, second, deadline, accepted
vars == <<cutoff, publication, first, second, deadline, accepted>>

\* Positions include independently established order within a second.
Init == /\ cutoff \in 0..4 /\ publication \in 0..4
        /\ first \in 0..4 /\ second \in 0..4 /\ deadline \in 0..4
        /\ accepted = FALSE
Accept == /\ ~accepted
          /\ (cutoff <= publication \/ Fault = "unfixed")
          /\ (publication < first \/ Fault = "earlyFirst")
          /\ (publication < second \/ Fault = "earlySecond")
          /\ ((first <= deadline /\ second <= deadline) \/ Fault = "late")
          /\ accepted' = TRUE
          /\ UNCHANGED <<cutoff, publication, first, second, deadline>>
Spec == Init /\ [][Accept]_vars

Fixed == accepted => cutoff <= publication
Future == accepted => publication < first /\ publication < second
Timely == accepted => first <= deadline /\ second <= deadline
NoBoundary == ~(accepted /\ first = deadline /\ second < first)
NoReverse == ~(accepted /\ first < second /\ publication = cutoff)
=============================================================================
