------------------------------- MODULE Joint --------------------------------
EXTENDS Naturals, Sequences
CONSTANT Fault

\* A book head identifies the ordered sequence of accepted proposals.
\* Each journal has an initial head and one possible append.
VARIABLES book, heads, offers, closed, last
vars == <<book, heads, offers, closed, last>>
Ids == {1, 2}
View == [base |-> book, journals |-> heads]
Empty == [ready |-> FALSE, view |-> View]
Init == /\ book = <<>> /\ heads = <<0, 0>> /\ closed = FALSE
        /\ offers = [p \in Ids |-> Empty]
        /\ last = [used |-> View, current |-> View, sealed |-> TRUE, winner |-> 0]

Write(j) ==
    /\ ~closed /\ heads[j] = 0
    /\ heads' = [heads EXCEPT ![j] = 1]
    /\ UNCHANGED <<book, offers, closed, last>>

\* A fresh approval of a revised proposal replaces the prior approval.
Approve(p) ==
    /\ Len(book) < 2
    /\ offers' = [offers EXCEPT ![p] = [ready |-> TRUE, view |-> View]]
    /\ UNCHANGED <<book, heads, closed, last>>

Close ==
    /\ ~closed /\ closed' = TRUE
    /\ UNCHANGED <<book, heads, offers, last>>

Accept(p) ==
    LET approved == offers[p].view IN
    /\ Len(book) < 2 /\ offers[p].ready
    /\ (closed \/ Fault = "open")
    /\ (approved.base = book \/ Fault = "staleBook")
    /\ \A j \in Ids : approved.journals[j] = heads[j]
         \/ (j = 1 /\ Fault = "skipFirst") \/ (j = 2 /\ Fault = "skipSecond")
    /\ last' = [used |-> approved, current |-> View, sealed |-> closed, winner |-> p]
    /\ book' = Append(book, IF Fault = "wrongWinner" THEN 3-p ELSE p)
    /\ closed' = FALSE
    /\ offers' = [offers EXCEPT ![p] = Empty]
    /\ UNCHANGED heads

Next == Close \/ (\E i \in Ids : Write(i) \/ Approve(i) \/ Accept(i))
Spec == Init /\ [][Next]_vars
BookCurrent == last.used.base = last.current.base
JournalsCurrent == last.used.journals = last.current.journals
Sealed == last.sealed
Winner == Len(book) > 0 => book = Append(last.current.base, last.winner)

\* The other offer still has the correct journal heads but lost the book race.
NoRace == ~(Len(book) = 1 /\ closed /\ \E p \in Ids :
    p # last.winner /\ offers[p].ready /\ offers[p].view.base = <<>>
    /\ offers[p].view.journals = heads /\ ~ENABLED Accept(p))
NoLateClaim == ~(closed /\ \E p \in Ids :
    offers[p].ready /\ offers[p].view.base = book
    /\ offers[p].view.journals # heads /\ ~ENABLED Accept(p))
NoSecond == ~(book = <<1, 2>> /\ heads = <<1, 1>>)
=============================================================================
