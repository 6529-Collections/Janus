---------------------------- MODULE Lifecycle ----------------------------
EXTENDS Naturals, FiniteSets, Sequences

\* One authoritative supply pool. Each key is a distinct one-unit obligation.
\* A revision changes the approval, not the identity of an obligation.
CONSTANTS Keys, Capacity, LastRevision, Fault, Schedule

\* The issuer example samples both sides of each boundary, skipping interior
\* seconds. A correction changes the active window but preserves old claims.
Times == CASE Schedule = "fixed" -> <<0>>
           [] Schedule = "shared" -> <<0,1,2,3>>
           [] Schedule = "generations" -> <<1,2,3,4,5,6,7>>
           [] Schedule = "handover" -> <<49,50,99,100,101,199,200>>
Window(r) == CASE Schedule = "fixed" -> <<0,1>>
               [] Schedule = "shared" -> <<1,3>>
               [] Schedule = "generations" -> <<<<1,7>>,<<2,5>>,<<6,7>>>>[r+1]
               [] Schedule = "handover" -> IF r = 0 THEN <<50,100>> ELSE <<101,200>>
Opens(r) == Window(r)[1]
Until(r) == Window(r)[2]
ASSUME Schedule = "handover" => LastRevision = 1

ASSUME Schedule = "generations" => LastRevision = 2
DistinctWindows == Schedule \in {"handover","generations"}

VARIABLES rev, book, journal, released, closing, offered, captured, pending,
          disputed, stale, approvals, lost, approved, everHeld, granted, cutoffs, tick

registers == <<rev, book, journal, released, closing, offered, captured, pending,
               disputed, stale, approvals, lost, approved, everHeld>>
vars == <<registers,granted,cutoffs,tick>>
now == Times[tick]
Members(s) == {s[i] : i \in 1..Len(s)}
Reserved == Members(book) \ released
Claimed == {journal[i][1] : i \in 1..Len(journal)}
InWindow(t,r) == Opens(r) <= t /\ t < Until(r)
Eligible(k,t,r) ==
    IF DistinctWindows THEN
        /\ granted[k] <= r
        /\ (InWindow(t,granted[k]) \/
            (Fault = "revive" /\ r = 2 /\ cutoffs[r] = 5 /\ granted[k] = 1 /\ t = 6))
        /\ IF granted[k] < r THEN t > cutoffs[r] ELSE TRUE
    ELSE InWindow(t,r)
CurrentHead == <<rev,Len(book),Len(journal)>>
None == <<>>
Init ==
    /\ granted = [k \in Keys |-> 0] /\ cutoffs = <<>> /\ tick = 1
    /\ rev = 0 /\ book = None /\ journal = None /\ released = {}
    /\ closing = FALSE /\ offered = None /\ approved = None /\ everHeld = {} /\ captured = None /\ pending = None
    /\ disputed = {} /\ stale = FALSE /\ approvals = 0 /\ lost = FALSE

\* One request can be paused between the eligibility read and the commit.
\* Other complete transactions can run at any time during that interval.
Request(kind,k) == <<kind,k,CurrentHead>>
Allowed(kind,k) ==
    /\ ~closing
    /\ CASE kind = "append" -> (k \notin Members(book) \/ Fault = "duplicate") /\ Cardinality(Reserved) < Capacity
                                /\ (~DistinctWindows \/ now <= Opens(rev))
         [] kind = "claim" -> /\ k \in Reserved \ Claimed
                              /\ (k \notin disputed \/ Fault = "claimDisputed")
                              /\ (Eligible(k,now,rev)
                                  \/ (Fault = "cutoff" /\ rev = 1 /\ granted[k] = 0
                                      /\ now = cutoffs[rev] /\ InWindow(now,0))
                                  \/ (Fault = "oldest" /\ rev = 2 /\ granted[k] = 1
                                      /\ now > cutoffs[rev] /\ InWindow(now,0))
                                  \/ (Fault = "restart" /\ rev = 2 /\ granted[k] = 1
                                      /\ InWindow(now,rev))
                                  \/ (Fault = "reset" /\ InWindow(now,rev))
                                  \/ (Fault = "early" /\ now < Opens(rev))
                                  \/ (Fault = "gap" /\ rev = 1 /\ now = 100)
                                  \/ (Fault = "priorWindow" /\ rev = 1 /\ InWindow(now,0)))

Prepare(kind,k) ==
    /\ pending = None /\ Allowed(kind,k)
    /\ pending' = Request(kind,k)
    /\ UNCHANGED <<rev,book,journal,released,closing,offered,captured,disputed,
                   stale,approvals,lost,approved,everHeld>>

Write(kind,k) ==
    /\ book' = IF kind = "append" THEN Append(book,k) ELSE book
    /\ journal' = IF kind = "claim" THEN Append(journal,<<k,now,rev>>) ELSE journal

Accept(kind,k) ==
    /\ Allowed(kind,k) /\ Write(kind,k)
    /\ UNCHANGED <<rev,released,closing,offered,captured,disputed,pending,
                   stale,approvals,lost,approved,everHeld>>

Finish ==
    /\ pending # None
    /\ LET kind == pending[1]
           k == pending[2]
           good == CurrentHead = pending[3] /\ Allowed(kind,k)
           bypass == (Fault = "stock" /\ kind = "append" /\ ~closing /\ k \notin Members(book)
                       /\ (Schedule # "handover" \/ (pending[3][1] = 1 /\ now = 101)))
                   \/ (Fault = "double" /\ kind = "claim" /\ ~closing /\ k \in Claimed)
                   \/ (Fault = "old" /\ rev # pending[3][1] /\ Allowed(kind,k)
                       /\ (Schedule # "handover" \/ (kind = "claim" /\ now = 99)))
                   \/ (Fault = "close" /\ closing /\ kind = "claim")
                   \/ (Fault = "late" /\ kind = "claim" /\ ~closing
                       /\ CurrentHead = pending[3] /\ now >= Until(rev))
       IN /\ IF good \/ bypass THEN Write(kind,k) ELSE UNCHANGED <<book,journal>>
          /\ stale' = (stale \/ (CurrentHead # pending[3] /\
                    <<book',journal'>> # <<book,journal>>))
    /\ pending' = None
    /\ UNCHANGED <<rev,released,closing,offered,captured,disputed,approvals,lost,approved,everHeld>>

\* A proposal fixes the predecessor, proposed releases and dispute set.
\* Only one proposal is outstanding. A stale offer can be replaced.
Releasable == IF Fault = "releaseClaimed" THEN Reserved \ disputed
              ELSE Reserved \ (Claimed \cup disputed)
Publish ==
    /\ rev < LastRevision
    /\ (offered = None \/ IF offered = None THEN FALSE ELSE offered[1] # CurrentHead)
    /\ approved = None
    /\ \E free \in SUBSET Releasable :
         \E hold \in SUBSET (Reserved \ (Claimed \cup free)) :
            offered' = <<CurrentHead,free,hold>>
    /\ rev' = IF Fault = "publish" THEN rev + 1 ELSE rev
    /\ UNCHANGED <<book,journal,released,closing,captured,pending,disputed,
                   approvals,approved,everHeld,stale,lost>>

Freeze ==
    /\ ~closing /\ rev < LastRevision
    /\ closing' = TRUE /\ captured' = CurrentHead
    /\ UNCHANGED <<rev,book,journal,released,offered,pending,disputed,stale,
                   approvals,lost,approved,everHeld>>

\* Withdraw a proposal without changing the decision or the captured heads.
\* The issuer can then publish new terms or abandon an unapproved closure.
Withdraw ==
    /\ offered # None /\ approved = None
    /\ offered' = None
    /\ UNCHANGED <<rev,book,journal,released,closing,captured,pending,
                   disputed,stale,approvals,lost,approved,everHeld>>

Reopen ==
    /\ closing /\ approved = None /\ offered = None
    /\ closing' = FALSE /\ captured' = None
    /\ UNCHANGED <<rev,book,journal,released,offered,pending,disputed,
                   stale,approvals,lost,approved,everHeld>>

Approve ==
    /\ closing /\ offered # None /\ approved = None
    /\ (offered[1] = captured \/ Fault = "wrongHead")
    /\ approved' = offered /\ approvals' = approvals + 1
    /\ UNCHANGED <<rev,book,journal,released,offered,pending,disputed,closing,
                   captured,lost,everHeld,stale>>

\* A replacement must implement the exact decision that received approval.
Correct ==
    /\ closing /\ approved # None /\ approved = offered
    \* The second correction can precede, coincide with or follow expiry at 5.
    /\ (Schedule # "generations" \/ IF rev = 0 THEN now = 1 ELSE now \in {3,5,6})
    /\ approved[1] = captured /\ captured = CurrentHead /\ rev < LastRevision
    /\ released' = IF Fault = "terms" THEN released ELSE released \cup approved[2]
    /\ disputed' = approved[3]
    /\ everHeld' = everHeld \cup disputed'
    /\ book' = IF Fault = "drop" THEN None ELSE book
    /\ lost' = (lost \/ ~((Reserved \ approved[2]) \subseteq Members(book'))
                     \/ released' # (released \cup approved[2]) \/ disputed' # approved[3])
    /\ rev' = rev + 1 /\ offered' = None /\ approved' = None
    /\ closing' = FALSE /\ captured' = None
    /\ journal' = IF Fault = "erase" THEN <<>> ELSE journal
    /\ UNCHANGED <<pending,stale,approvals>>

Decide == Publish \/ Freeze \/ Withdraw \/ Reopen \/ Approve \/ Correct \/ Finish
       \/ \E k \in Keys, kind \in {"append","claim"} : Prepare(kind,k) \/ Accept(kind,k)

\* Expiry alone changes no obligation.
Tick == tick < Len(Times) /\ tick' = tick + 1 /\ UNCHANGED <<registers,granted,cutoffs>>
\* Append assigns a window exactly once. A later correction adds its
\* cutoff without changing the tests for routes already in the journal.
Step == /\ Decide /\ UNCHANGED tick
        /\ granted' = IF DistinctWindows /\ Len(book') > Len(book)
                       THEN [granted EXCEPT ![book'[Len(book')]] = rev] ELSE granted
        /\ cutoffs' = IF DistinctWindows /\ closing /\ rev' > rev
                       THEN Append(cutoffs,now) ELSE cutoffs
Next == Step \/ Tick

Spec == Init /\ [][Next]_vars
Supply == Cardinality(Reserved) <= Capacity
KeepRoutes == [][Len(journal') >= Len(journal) /\ SubSeq(journal', 1, Len(journal)) = journal]_vars
Once == Len(journal) = Cardinality(Claimed)
Timely == \A i \in 1..Len(journal) :
            LET at == journal[i][2]
                r == journal[i][3]
            IN /\ r \in 0..rev
               \* Specify the audit independently of Eligible and InWindow.
               /\ LET issued == IF DistinctWindows THEN granted[journal[i][1]] ELSE r
                  IN /\ issued <= r
                     /\ Window(issued)[1] <= at /\ at < Window(issued)[2]
                     /\ IF issued < r THEN at > cutoffs[r] ELSE TRUE
               /\ IF i = 1 THEN TRUE
                  ELSE journal[i-1][2] <= at /\ journal[i-1][3] <= r
Current == ~stale
Serialized == closing => CurrentHead = captured
Carry == ~lost /\ Claimed \subseteq Reserved /\ disputed \subseteq (Reserved \ Claimed)
Authorized == IF approved = None THEN rev = approvals
              ELSE /\ closing /\ approvals = rev + 1
                   /\ approved = offered /\ approved[1] = captured
Shape == /\ Len(book) = Cardinality(Members(book))
         /\ Members(book) \subseteq Keys /\ released \subseteq Members(book)
         /\ rev \in 0..LastRevision
\* Negated reachability goals, used only in separate witness runs.
PausedClaim == IF pending = None THEN FALSE
               ELSE pending[1] = "claim" /\ pending[3][1] < rev
NoExpiryCorrection == ~(rev = 2 /\ cutoffs[2] = 5 /\
    \E k \in Reserved \ (Claimed \cup disputed) : granted[k] = 1 /\ ~Allowed("claim",k))
NoAfterExpiry == ~(rev = 2 /\ cutoffs[2] = 6 /\
    \E i \in 1..Len(journal) : granted[journal[i][1]] = 2 /\ journal[i][2] = 6 /\
      \E k \in Reserved \ (Claimed \cup disputed) : granted[k] = 1 /\ ~Allowed("claim",k))
NoSecondGeneration == ~(rev = 2 /\ released # {} /\
    \E i \in 1..Len(journal) : granted[journal[i][1]] = 1 /\
                                journal[i][2] = 4 /\ journal[i][3] = 2)
NoMixed == ~(rev = 2 /\ Len(journal) = 2 /\
    {granted[journal[i][1]] : i \in 1..Len(journal)} = {0,1} /\
    \A i \in 1..Len(journal) : journal[i][3] = 2)
NoCorrection == ~(IF PausedClaim THEN
                    pending[2] \in released /\ pending[3][3] > 0
                  ELSE FALSE)
NoContested == ~(IF PausedClaim THEN pending[2] \in disputed ELSE FALSE)
NoResolvedRelease == everHeld \cap released = {}
NoStaleOffer == ~(IF offered = None THEN FALSE
                  ELSE closing /\ offered[1] # captured /\ approved = None)

\* With two places, appending the third key requires an explicit release.
\* The first claim stays charged when the third key claims at reopening.
NoHandover == ~(IF Len(book) # 3 \/ Len(journal) # 2 THEN FALSE
                 ELSE /\ journal[1] = <<book[1],99,0>> /\ released = {book[2]}
                      /\ journal[2] = <<book[3],101,1>> /\ Claimed = Reserved)

\* Action witnesses cover paths that return to an already visited state.
NoWithdrawal == [][~(IF offered = None THEN FALSE
                      ELSE Withdraw /\ closing /\ offered[1] = captured)]_vars
NoReopen == [][~Reopen]_vars
NoOpeningClaim == [][~(now = Opens(rev) /\ Len(journal') > Len(journal))]_vars
RefuseAtExpiry == IF pending = None THEN FALSE
                  ELSE /\ pending[1] = "claim" /\ pending[3] = CurrentHead
                       /\ now = Until(rev) /\ ~closing /\ pending' = None
                       /\ UNCHANGED journal
NoLateRefusal == [][~RefuseAtExpiry]_vars
NoGapRefusal == [][~(now = 100 /\ rev = 0 /\ RefuseAtExpiry)]_vars
NoStaleRefusal == [][~(IF pending = None THEN FALSE
                        ELSE /\ pending[1] = "claim" /\ pending[3][1] = 0
                             /\ rev = 1 /\ now = 99 /\ Allowed("claim",pending[2])
                             /\ pending' = None /\ UNCHANGED journal)]_vars
=============================================================================
