---------------------------- MODULE Lifecycle ----------------------------
EXTENDS Naturals, FiniteSets, Sequences

\* One authoritative supply pool. Each key is a distinct one-unit obligation.
\* A revision changes the approval, not the identity of an obligation.
CONSTANTS Keys, Capacity, LastRevision, Fault, Opens, Until, Horizon
ASSUME Opens < Until
VARIABLES rev, book, journal, released, closing, offered, captured, pending,
          disputed, stale, approvals, lost, approved, everHeld, now

registers == <<rev, book, journal, released, closing, offered, captured, pending,
               disputed, stale, approvals, lost, approved, everHeld>>
vars == <<registers,now>>
Members(s) == {s[i] : i \in 1..Len(s)}
Reserved == Members(book) \ released
Claimed == {journal[i][1] : i \in 1..Len(journal)}
InWindow(t) == Opens <= t /\ t < Until
CurrentHead == <<rev,Len(book),Len(journal)>>
None == <<>>
Init ==
    /\ now = 0
    /\ rev = 0 /\ book = None /\ journal = None /\ released = {}
    /\ closing = FALSE /\ offered = None /\ approved = None /\ everHeld = {} /\ captured = None /\ pending = None
    /\ disputed = {} /\ stale = FALSE /\ approvals = 0 /\ lost = FALSE

\* One request can be paused between the eligibility read and the commit.
\* Other complete transactions can run at any time during that interval.
Request(kind,k) == <<kind,k,CurrentHead>>
Allowed(kind,k) ==
    /\ ~closing
    /\ CASE kind = "append" -> (k \notin Members(book) \/ Fault = "duplicate") /\ Cardinality(Reserved) < Capacity
         [] kind = "claim" -> /\ k \in Reserved \ Claimed
                              /\ (k \notin disputed \/ Fault = "claimDisputed")
                              /\ (InWindow(now) \/ (Fault = "early" /\ now < Opens))

Prepare(kind,k) ==
    /\ pending = None /\ Allowed(kind,k)
    /\ pending' = Request(kind,k)
    /\ UNCHANGED <<rev,book,journal,released,closing,offered,captured,disputed,
                   stale,approvals,lost,approved,everHeld>>

Write(kind,k) ==
    /\ book' = IF kind = "append" THEN Append(book,k) ELSE book
    /\ journal' = IF kind = "claim" THEN Append(journal,<<k,now>>) ELSE journal

Accept(kind,k) ==
    /\ Allowed(kind,k) /\ Write(kind,k)
    /\ UNCHANGED <<rev,released,closing,offered,captured,disputed,pending,
                   stale,approvals,lost,approved,everHeld>>

Finish ==
    /\ pending # None
    /\ LET kind == pending[1]
           k == pending[2]
           good == CurrentHead = pending[3] /\ Allowed(kind,k)
           bypass == (Fault = "stock" /\ kind = "append" /\ ~closing /\ k \notin Members(book))
                   \/ (Fault = "double" /\ kind = "claim" /\ ~closing /\ k \in Claimed)
                   \/ (Fault = "old" /\ rev # pending[3][1] /\ Allowed(kind,k))
                   \/ (Fault = "close" /\ closing /\ kind = "claim")
                   \/ (Fault = "late" /\ kind = "claim" /\ ~closing
                       /\ CurrentHead = pending[3] /\ now >= Until)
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
    /\ approved[1] = captured /\ captured = CurrentHead /\ rev < LastRevision
    /\ released' = IF Fault = "terms" THEN released ELSE released \cup approved[2]
    /\ disputed' = approved[3]
    /\ everHeld' = everHeld \cup disputed'
    /\ book' = IF Fault = "drop" THEN None ELSE book
    /\ lost' = (lost \/ ~((Reserved \ approved[2]) \subseteq Members(book'))
                     \/ released' # (released \cup approved[2]) \/ disputed' # approved[3])
    /\ rev' = rev + 1 /\ offered' = None /\ approved' = None
    /\ closing' = FALSE /\ captured' = None
    /\ UNCHANGED <<journal,pending,stale,approvals>>

Decide == Publish \/ Freeze \/ Withdraw \/ Reopen \/ Approve \/ Correct \/ Finish
       \/ \E k \in Keys, kind \in {"append","claim"} : Prepare(kind,k) \/ Accept(kind,k)

\* Expiry alone changes no obligation. One window applies across revisions.
Tick == now < Horizon /\ now' = now + 1 /\ UNCHANGED registers
Next == (Decide /\ UNCHANGED now) \/ Tick

Spec == Init /\ [][Next]_vars
Supply == Cardinality(Reserved) <= Capacity
Once == Len(journal) = Cardinality(Claimed)
Timely == \A i \in 1..Len(journal) :
            /\ journal[i][2] \in Opens..(Until - 1)
            /\ IF i = 1 THEN TRUE ELSE journal[i-1][2] <= journal[i][2]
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
NoCorrection == ~(IF PausedClaim THEN
                    pending[2] \in released /\ pending[3][3] > 0
                  ELSE FALSE)
NoContested == ~(IF PausedClaim THEN pending[2] \in disputed ELSE FALSE)
NoResolvedRelease == everHeld \cap released = {}
NoStaleOffer == ~(IF offered = None THEN FALSE
                  ELSE closing /\ offered[1] # captured /\ approved = None)

\* Action witnesses cover paths that return to an already visited state.
NoWithdrawal == [][~(IF offered = None THEN FALSE
                      ELSE Withdraw /\ closing /\ offered[1] = captured)]_vars
NoReopen == [][~Reopen]_vars
NoOpeningClaim == [][~(now = Opens /\ Len(journal') > Len(journal))]_vars
NoLateRefusal == [][~(IF pending = None THEN FALSE
                       ELSE /\ pending[1] = "claim" /\ pending[3] = CurrentHead
                            /\ now = Until /\ ~closing /\ pending' = None
                            /\ UNCHANGED journal)]_vars
=============================================================================
