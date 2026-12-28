------------------------------- MODULE Draw -------------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES stage, now, attempt, publication, terms, used, decisionAt, prior, permits, supply
vars == <<stage, now, attempt, publication, terms, used, decisionAt, prior, permits, supply>>
\* One event per evidence position. Events 1..8 are public at their index.
\* The issuer fixes the inputs at 0. Each tick is one second. Subsecond order lies outside this model.
Events == 1..8
Init == /\ supply = "held" /\ permits \in SUBSET {"late", "missing", "malformed"} /\ stage = "ready" /\ now = 0 /\ attempt = 0 /\ publication = 0
        /\ terms = {} /\ used = {} /\ decisionAt = 0 /\ prior = {}
\* In this schedule the fallback notice is due by the end of the cancellation deadline.
NoticeCutoff == decisionAt + 2
NextDecision == decisionAt + 4
NextCutoff == NextDecision + 1
\* This prior pair selects a gap in the fallback notice record, independent of event gaps.
NoticeGap == prior = {2,4}
Publish(pair, due) ==
    /\ stage = "ready" /\ attempt < 2
    /\ (now > 0 \/ Fault = "unfixed")
    /\ (\A e \in pair : now < e \/ Fault = "known")
    /\ (pair \cap prior = {} \/ Fault = "known")
    /\ (attempt = 0 \/ now <= NoticeCutoff \/ Fault = "lateNotice")
    /\ (attempt = 0 \/ (~NoticeGap /\ (due = NextDecision \/ Fault \in {"atCutoff","sameDecision","atDeadline"})))
    /\ (due > now \/ (Fault = "atDeadline" /\ attempt = 1 /\ due = NoticeCutoff) \/ (Fault = "atCutoff" /\ attempt = 1 /\ due = decisionAt + 1) \/ (Fault = "sameDecision" /\ attempt = 1 /\ due = decisionAt))
    /\ stage' = "committed" /\ publication' = now /\ terms' = pair
    /\ decisionAt' = due /\ attempt' = attempt + 1
    /\ UNCHANGED <<now, used, prior, permits, supply>>
Tick == /\ now < 15 /\ stage \in {"ready","committed","awarded","failed"}
        /\ ~(stage = "ready" /\ attempt = 1 /\ now > NextCutoff)
        /\ now' = now + 1
        /\ UNCHANGED <<stage, attempt, publication, terms, used, decisionAt, prior, permits, supply>>
Observe(e) ==
    /\ stage \in {"committed","lapsed"} /\ e <= now /\ e \notin used
    /\ e <= decisionAt + 1
    /\ (e \in terms \/ Fault = "substitute")
    /\ used' = used \cup {e}
    /\ UNCHANGED <<stage, now, attempt, publication, terms, decisionAt, prior, permits, supply>>
\* The event pair fixes a replay failure in this finite example.
\* The issuer has no choice between failure and success for a given pair.
Outcome == IF terms \in {{4,6},{5,6}} THEN "failed" ELSE "awarded"
OnTime == \A e \in terms : e <= decisionAt
\* Events 2 and 3 are malformed if present by the cutoff.
\* Event 8 has an unresolved record. A gap takes precedence over failure.
Gap == 8 \in terms
Bad == {2,3}
Usable == ~Gap /\ OnTime /\ terms \cap Bad = {}
Cutoff == decisionAt + 1
Deadline == decisionAt + 2
Verdict == IF Outcome = "awarded" THEN "publishedAward" ELSE "publishedError"
Decide ==
    /\ stage = "committed" /\ terms \subseteq used
    /\ Usable
    /\ (now = Deadline \/ (Fault = "late" /\ now > Deadline) \/ (Fault = "early" /\ now = Cutoff))
    /\ stage' \in {"awarded", "failed"}
    /\ (stage' = Outcome \/ Fault = "choice")
    /\ UNCHANGED <<now, attempt, publication, terms, used, decisionAt, prior, permits, supply>>
Report ==
    /\ stage \in {"awarded", "failed", "lapsed"}
    /\ (terms \subseteq used \/ Fault = "unobserved")
    /\ stage' \in {"publishedAward", "publishedError"}
    /\ (stage' = Verdict \/ Fault = "misreport")
    /\ supply' = IF stage' = "publishedAward" THEN "charged" ELSE "free"
    /\ UNCHANGED <<now, attempt, publication, terms, used, decisionAt, prior, permits>>
Malformed(pair, due) == {e \in pair \cap Bad : e <= due + 1}
Causes(pair, due) ==
    (IF Malformed(pair, due) # {} THEN {"malformed"} ELSE {}) \cup
    (IF due + 1 \in pair THEN {"late"} ELSE {}) \cup
    (IF \E e \in pair : e > due + 1 THEN {"missing"} ELSE {})
Failures == Causes(terms, decisionAt)
Eligible == attempt = 1 /\ decisionAt <= 4 /\ Failures \subseteq permits
\* This pair has no conclusive cancellation timestamp in the frozen record.
TimeGap == terms = {2,7}
CanRestart == attempt = 1 /\ decisionAt <= 4 /\ ~TimeGap
    /\ (now = Deadline \/ Fault = "lateCancel") /\ Fault # "skip"
    /\ (Failures \subseteq permits \/ Fault = "policy"
        \/ (Fault = "missingAsLate" /\ "late" \in permits /\ Failures = {"missing"})
        \/ (Fault = "oneCause" /\ Failures \cap permits # {}))
Cancel ==
    /\ stage = "committed" /\ now > Cutoff /\ (~Gap \/ Fault = "ignoreGap")
    /\ (~Usable \/ Fault = "discard")
    /\ ({e \in terms : e <= Cutoff} \subseteq used \/ Fault = "noEvidence"
        \/ (Fault = "skipLate" /\ Cutoff \in terms /\ Cutoff \notin Bad /\ terms \ {Cutoff} = used))
    /\ (~Eligible \/ (now = Deadline /\ ~TimeGap) \/ now > NextCutoff
        \/ Fault = "lateCancel" \/ (Fault = "earlyFree" /\ now > Deadline))
    /\ stage' = IF CanRestart THEN "ready"
                ELSE IF Eligible /\ TimeGap /\ Fault # "missingTime" THEN "uncertain" ELSE "closed"
    /\ prior' = terms /\ used' = {} /\ terms' = {}
    /\ supply' = IF stage' = "ready" THEN "held" ELSE "free"
    /\ UNCHANGED <<now, attempt, publication, decisionAt, permits>>
Unresolved ==
    /\ stage = "committed" /\ (now > Cutoff \/ Fault = "earlyGap") /\ (Gap \/ Fault = "falseGap")
    /\ stage' = "unresolved" /\ supply' = "free"
    /\ UNCHANGED <<now, attempt, publication, terms, used, decisionAt, prior, permits>>
Expire ==
    /\ stage = "ready" /\ attempt = 1 /\ (now > NextCutoff \/ (Fault = "earlyExpiry" /\ now > NoticeCutoff))
    /\ stage' = (IF NoticeGap /\ Fault # "lostNotice" THEN "uncertain" ELSE "expired") /\ supply' = "free"
    /\ UNCHANGED <<now, attempt, publication, terms, used, decisionAt, prior, permits>>
FreeEarly ==
    /\ Fault = "freeEarly" /\ stage = "committed"
    /\ supply' = "free"
    /\ UNCHANGED <<stage, now, attempt, publication, terms, used, decisionAt, prior, permits>>
Lapse == /\ (stage = "committed" \/ stage \in {"awarded","failed"})
         /\ now > Deadline /\ Usable
         /\ stage' = "lapsed"
         /\ UNCHANGED <<now, attempt, publication, terms, used, decisionAt, prior, permits, supply>>
Retry == /\ \/ (Fault = "retry" /\ stage = "failed")
            \/ (Fault = "afterReport" /\ stage = "publishedAward")
            \/ (Fault = "afterGap" /\ stage = "unresolved")
            \/ (Fault = "afterLapse" /\ stage = "lapsed")
         /\ stage' = "ready"
         /\ UNCHANGED <<now, attempt, publication, terms, used, decisionAt, prior, permits, supply>>
ChangeVerdict ==
    /\ \/ (Fault = "revoke" /\ stage = "publishedAward")
       \/ (Fault = "resurrect" /\ stage = "closed")
       \/ (Fault = "abandon" /\ stage = "lapsed")
    /\ stage' = IF Fault = "resurrect" THEN "publishedAward" ELSE "closed"
    /\ supply' = IF Fault = "resurrect" THEN "charged" ELSE "free"
    /\ UNCHANGED <<now, attempt, publication, terms, used, decisionAt, prior, permits>>
Next == ChangeVerdict \/ Expire \/ FreeEarly \/ Unresolved \/ Lapse \/ Tick \/ Decide \/ Report \/ Cancel \/ Retry \/ (\E e \in Events : Observe(e))
        \/ (\E a,b,d \in Events : a < b /\ Publish({a,b},d))
Spec == Init /\ [][Next]_vars
Fixed == attempt > 0 => publication > 0
Future == \A e \in terms : e > publication
Bound == used \subseteq terms
Fresh == terms \cap prior = {}
Determined == stage \in {"awarded","failed"} => stage = Outcome
Published == stage \in {"publishedAward","publishedError"} => terms # {} /\ Usable /\ stage = Verdict /\ terms = used
\* Check each event against the original policy independently of Causes.
Allowed(pair, due) ==
    \A e \in pair :
        IF e > due + 1 THEN "missing" \in permits
        ELSE /\ (e > due => "late" \in permits)
             /\ (e \in {2,3} => "malformed" \in permits)
Authorized == attempt = 1 /\ decisionAt <= 4 /\ Allowed(terms, decisionAt)
Policy == (attempt = 2 /\ stage = "committed") => Allowed(prior, decisionAt - 4)
Timely == [][(stage = "committed" /\ stage' \in {"awarded","failed"}) => now = Deadline]_vars
Cancellation == [][(stage = "committed" /\ stage' \in {"ready","closed","uncertain"}) =>
    (now > Cutoff /\ ~Gap /\ (\A e \in terms : e <= decisionAt + 1 => e \in used) /\ (stage' = "ready" => now = Deadline))]_vars
Advance == [][(attempt = 1 /\ attempt' = 2) => decisionAt' > NoticeCutoff]_vars
Scheduled == [][(stage = "ready" /\ attempt = 1) =>
    ((stage' = "committed" => now <= NoticeCutoff) /\ (stage' \in {"expired","uncertain"} =>
     now > NextCutoff /\ (NoticeGap <=> stage' = "uncertain")))]_vars
NoDeferred == [][~(stage = "committed" /\ stage' = "awarded" /\ now = Deadline /\ publication = 1 /\ terms = {4,5} /\ decisionAt = 5)]_vars
Final == {"uncertain","expired","unresolved","closed","publishedAward","publishedError","lapsed","awarded","failed"}
Terminal == {"uncertain","expired","unresolved","closed","publishedAward","publishedError"}
Absorbing == [][(stage \in Terminal) => (vars' = vars)]_vars
Honored == [][(stage \in {"awarded","failed","lapsed"}) =>
    stage' \in {"awarded","failed","lapsed","publishedAward","publishedError"}]_vars
Triggered == [][(stage = "committed" /\ stage' \in {"ready","closed","uncertain"}) =>
    ((stage' = "ready") <=> (Authorized /\ ~TimeGap /\ now = Deadline))]_vars
WaitForRecord == [][(stage = "committed" /\ stage' \in {"closed","uncertain"} /\ Authorized) =>
    (now > NextCutoff /\ (TimeGap <=> stage' = "uncertain"))]_vars
NoDelayedClose == ~(stage = "closed" /\ attempt = 1 /\ prior = {2,3} /\ decisionAt = 3
                    /\ "malformed" \in permits /\ now = 9)
NoUnknownTime == ~(stage = "uncertain" /\ prior = {2,7})
NoPartial == ~(stage = "closed" /\ decisionAt = 4 /\ prior = {2,5} /\ permits = {"late"} /\ now = 6)
NoBothCauses == ~(stage = "ready" /\ decisionAt = 4 /\ prior = {2,5})
NoMissing == ~(stage = "closed" /\ prior = {6,7} /\ decisionAt = 4 /\ permits = {"late"} /\ now = 6)
NoLateMalformed == ~(stage = "ready" /\ prior = {3,4} /\ decisionAt = 2 /\ permits = {"malformed","late","missing"})
NoLateRequired == ~(stage = "closed" /\ prior = {3,4} /\ decisionAt = 2
                     /\ permits = {"malformed","missing"} /\ now = 4)
NoRetry == [][(stage \in Final) => (stage' \in Final /\ attempt' = attempt /\ terms' = terms)]_vars
NoDiscard == [][(stage = "committed" /\ stage' \in {"ready","closed","uncertain"}) => ~Usable]_vars
NoLapse == ~(stage = "lapsed" /\ used = terms /\ Outcome = "awarded")
NoClosure == ~(stage = "closed" /\ attempt = 2)
Held == supply = CASE stage = "publishedAward" -> "charged"
                   [] stage \in {"publishedError","closed","unresolved","expired","uncertain"} -> "free"
                   [] OTHER -> "held"
GapClosed == stage = "unresolved" => Gap /\ now > Cutoff
NoGap == ~(stage = "unresolved" /\ OnTime)
NoMixedGap == ~(stage = "unresolved" /\ terms = {6,8} /\ decisionAt = 5)
NoExpiry == ~(stage = "expired" /\ prior = {6,7} /\ decisionAt = 4)
NoNoticeGap == ~(stage = "uncertain" /\ prior = {2,4})
NoBoundary == ~(stage = "publishedAward" /\ now = Deadline)
NoRecovery == ~(attempt = 2 /\ stage = "publishedAward" /\ Outcome = "awarded")
NoFailure == stage # "publishedError"
NoLateReport == ~(stage = "publishedAward" /\ now > Deadline)
NoSecondFailure == ~(stage = "publishedError" /\ attempt = 2)
NoInvalidRecovery == ~(stage = "ready" /\ prior = {2,3} /\ decisionAt = 3)
NoInvalid == ~(stage = "closed" /\ 2 \in prior /\ decisionAt = 6)
=============================================================================
