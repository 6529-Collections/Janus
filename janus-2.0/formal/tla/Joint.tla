------------------------------- MODULE Joint --------------------------------
EXTENDS Naturals, Sequences
CONSTANT Fault

\* A book head identifies the ordered sequence of accepted proposals.
\* Each journal has an initial head and one possible append.
VARIABLES book, heads, offers, closed, last, pending, bad, released
vars == <<book, heads, offers, closed, last, pending, bad, released>>
Ids == {1, 2}
View == [base |-> book, journals |-> heads]
Empty == [ready |-> FALSE, view |-> View, release |-> {}]
Idle == [target |-> 0, base |-> <<>>, head |-> 0]
Init == /\ released = {} /\ pending = Idle /\ bad = {}
        /\ book = <<>> /\ heads = <<0, 0>> /\ closed = FALSE
        /\ offers = [p \in Ids |-> Empty]
        /\ last = [used |-> View, current |-> View, sealed |-> TRUE, winner |-> 0, before |-> {}, terms |-> {}]

Write(j) ==
    /\ ~closed /\ heads[j] = 0 /\ (j \notin released \/ Fault = "routeReleased")
    /\ heads' = [heads EXCEPT ![j] = 1]
    /\ UNCHANGED <<book, offers, closed, last, pending, bad, released>>

\* A fresh approval of a revised proposal replaces the prior approval.
\* Each target represents one indivisible award. Each approval can
\* release any subset of the intact awards in its recorded snapshot.
Approve(p, drop) ==
    /\ \A j \in drop : heads[j] = 0 /\ j \notin released
    /\ Len(book) < 2
    /\ offers' = [offers EXCEPT ![p] = [ready |-> TRUE, view |-> View, release |-> drop]]
    /\ UNCHANGED <<book, heads, closed, last, pending, bad, released>>

Close ==
    /\ ~closed /\ closed' = TRUE
    /\ UNCHANGED <<book, heads, offers, last, pending, bad, released>>

Accept(p) ==
    LET approved == offers[p].view IN
    /\ Len(book) < 2 /\ offers[p].ready
    /\ (closed \/ Fault = "open")
    /\ (approved.base = book \/ Fault = "staleBook")
    /\ \A j \in Ids : approved.journals[j] = heads[j]
         \/ (j = 1 /\ Fault = "skipFirst") \/ (j = 2 /\ Fault = "skipSecond")
    /\ released' = IF Fault = "forget" THEN offers[p].release
                   ELSE IF Fault = "releaseRouted" THEN Ids
                   ELSE IF Fault = "ignoreTerms" THEN released
                   ELSE released \cup offers[p].release
    /\ last' = [used |-> approved, current |-> View, sealed |-> closed, winner |-> p,
                 before |-> released, terms |-> offers[p].release]
    /\ book' = Append(book, IF Fault = "wrongWinner" THEN 3-p ELSE p)
    /\ closed' = FALSE
    /\ offers' = [offers EXCEPT ![p] = Empty]
    /\ heads' = IF Fault = "erase" THEN <<0,0>> ELSE heads
    /\ UNCHANGED <<pending, bad>>

\* One in-flight claim competes with instant writes and both replacements.
\* A new request can supersede an abandoned or stale request.
Start(j) ==
    /\ ~closed /\ heads[j] = 0 /\ j \notin released
    /\ pending' = [target |-> j, base |-> book, head |-> heads[j]]
    /\ UNCHANGED <<book, heads, offers, closed, last, bad, released>>

Commit(j) ==
    /\ pending.target = j
    /\ (~closed \/ Fault = "claimClosed")
    /\ (pending.base = book \/ Fault = "claimBook")
    /\ (pending.head = heads[j] \/ Fault = "claimHead")
    /\ bad' = (IF closed THEN {"closed"} ELSE {})
              \cup (IF pending.base # book THEN {"book"} ELSE {})
              \cup (IF pending.head # heads[j] THEN {"head"} ELSE {})
    /\ heads' = [heads EXCEPT ![j] = 1]
    /\ pending' = Idle
    /\ UNCHANGED <<book, offers, closed, last, released>>

ClaimCurrent == bad = {}
NoStaleBook == ~(~closed /\ Len(book) = 1 /\ pending.target = 1
    /\ pending.base = <<>> /\ heads[1] = 0 /\ ~ENABLED Commit(1))
NoStaleHead == ~(~closed /\ pending.target = 2 /\ pending.base = book
    /\ heads[2] = 1 /\ ~ENABLED Commit(2))
NoIndependent == ~(pending.target = 1 /\ heads = <<0, 1>> /\ ENABLED Commit(1))
NoFreshClaim == ~(Len(book) = 2 /\ ENABLED Commit(2))

NoReleasedRoute == \A j \in released : heads[j] = 0
Terms == last.winner # 0 => released = last.before \cup last.terms
KeepHeads == [][\A j \in Ids : heads'[j] >= heads[j]]_vars
KeepReleases == [][released \subseteq released']_vars
NoMixedRelease == ~(released = {1} /\ heads = <<0, 1>>)
NoReleaseRace == ~(pending.target = 2 /\ 2 \in released /\ ~closed /\ ~ENABLED Commit(2))
NoJointRelease == ~(released = Ids /\ Len(book) = 2)

Next == Close \/ (\E i \in Ids : Write(i) \/ Start(i) \/ Commit(i) \/ Accept(i) \/ (\E drop \in SUBSET Ids : Approve(i, drop)))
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
