------------------------------- MODULE Draw -------------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES stage, now, attempt, publication, terms, used, decisionAt, prior, permits
vars == <<stage, now, attempt, publication, terms, used, decisionAt, prior, permits>>
\* One event per evidence position. Events 1..6 are public at their index.
\* The issuer fixes the inputs at 0. Each tick is one second. Subsecond order lies outside this model.
Events == 1..6
Init == /\ permits \in BOOLEAN /\ stage = "ready" /\ now = 0 /\ attempt = 0 /\ publication = 0
        /\ terms = {} /\ used = {} /\ decisionAt = 0 /\ prior = {}
Publish(pair, due) ==
    /\ stage = "ready" /\ attempt < 2
    /\ (now > 0 \/ Fault = "unfixed")
    /\ (\A e \in pair : now < e \/ Fault = "known")
    /\ (pair \cap prior = {} \/ Fault = "known")
    /\ (due > now \/ (Fault = "sameDecision" /\ attempt = 1 /\ due = decisionAt))
    /\ stage' = "committed" /\ publication' = now /\ terms' = pair
    /\ decisionAt' = due /\ attempt' = attempt + 1
    /\ UNCHANGED <<now, used, prior, permits>>
Tick == /\ now < 8 /\ stage \in {"ready","committed","awarded","failed"}
        /\ now' = now + 1
        /\ UNCHANGED <<stage, attempt, publication, terms, used, decisionAt, prior, permits>>
Observe(e) ==
    /\ stage \in {"committed","lapsed"} /\ e <= now /\ e \notin used
    /\ (e \in terms \/ Fault = "substitute")
    /\ used' = used \cup {e}
    /\ UNCHANGED <<stage, now, attempt, publication, terms, decisionAt, prior, permits>>
\* The event pair fixes a replay failure in this finite example.
\* The issuer has no choice between failure and success for a given pair.
Outcome == IF terms \in {{3,4},{5,6}} THEN "failed" ELSE "awarded"
OnTime == \A e \in terms : e <= decisionAt
\* Event 2 represents a malformed source output. All other outputs convert.
Usable == OnTime /\ 2 \notin terms
Verdict == IF Outcome = "awarded" THEN "publishedAward" ELSE "publishedError"
Decide ==
    /\ stage = "committed" /\ terms \subseteq used
    /\ Usable
    /\ (now \in decisionAt..(decisionAt+1) \/ (Fault = "late" /\ now > decisionAt+1))
    /\ stage' \in {"awarded", "failed"}
    /\ (stage' = Outcome \/ Fault = "choice")
    /\ UNCHANGED <<now, attempt, publication, terms, used, decisionAt, prior, permits>>
Report ==
    /\ stage \in {"awarded", "failed", "lapsed"}
    /\ (terms \subseteq used \/ Fault = "unobserved")
    /\ stage' \in {"publishedAward", "publishedError"}
    /\ (stage' = Verdict \/ Fault = "misreport")
    /\ UNCHANGED <<now, attempt, publication, terms, used, decisionAt, prior, permits>>
Cancel ==
    /\ stage = "committed" /\ now > decisionAt
    /\ (~Usable \/ Fault = "discard")
    /\ (~OnTime \/ 2 \in used \/ Fault \in {"discard","noEvidence"})
    /\ stage' = IF attempt < 2 /\ (now = decisionAt + 1 \/ Fault = "lateCancel") /\ (permits \/ Fault = "policy") THEN "ready" ELSE "closed"
    /\ prior' = terms /\ used' = {} /\ terms' = {}
    /\ UNCHANGED <<now, attempt, publication, decisionAt, permits>>
Lapse == /\ (stage = "committed" \/ stage \in {"awarded","failed"})
         /\ now > decisionAt + 1 /\ Usable
         /\ stage' = "lapsed"
         /\ UNCHANGED <<now, attempt, publication, terms, used, decisionAt, prior, permits>>
Retry == /\ \/ (Fault = "retry" /\ stage = "failed")
            \/ (Fault = "afterReport" /\ stage = "publishedAward")
            \/ (Fault = "afterLapse" /\ stage = "lapsed")
         /\ stage' = "ready"
         /\ UNCHANGED <<now, attempt, publication, terms, used, decisionAt, prior, permits>>
Next == Lapse \/ Tick \/ Decide \/ Report \/ Cancel \/ Retry \/ (\E e \in Events : Observe(e))
        \/ (\E a,b,d \in Events : a < b /\ Publish({a,b},d))
Spec == Init /\ [][Next]_vars
Fixed == attempt > 0 => publication > 0
Future == \A e \in terms : e > publication
Bound == used \subseteq terms
Fresh == terms \cap prior = {}
Determined == stage \in {"awarded","failed"} => stage = Outcome
Published == stage \in {"publishedAward","publishedError"} => Usable /\ stage = Verdict /\ terms = used
Policy == attempt = 2 => permits
Timely == [][(stage = "committed" /\ stage' \in {"awarded","failed"}) => now \in decisionAt..(decisionAt+1)]_vars
Cancellation == [][(stage = "committed" /\ stage' \in {"ready","closed"}) =>
    (now > decisionAt /\ (~OnTime \/ 2 \in used) /\ (stage' = "ready" => now = decisionAt+1))]_vars
Advance == [][(attempt = 1 /\ attempt' = 2) => decisionAt' > decisionAt]_vars
NoDeferred == [][~(stage = "committed" /\ stage' = "awarded" /\ now = decisionAt+1)]_vars
Final == {"closed","publishedAward","publishedError","lapsed","awarded","failed"}
NoRetry == [][(stage \in Final) => (stage' \in Final /\ attempt' = attempt /\ terms' = terms)]_vars
NoDiscard == [][(stage = "committed" /\ stage' \in {"ready","closed"}) => ~Usable]_vars
NoLapse == ~(stage = "lapsed" /\ used = terms /\ Outcome = "awarded")
NoClosure == ~(stage = "closed" /\ attempt = 2)
NoBoundary == ~(stage = "publishedAward" /\ now = decisionAt + 1)
NoRecovery == ~(attempt = 2 /\ stage = "publishedAward" /\ Outcome = "awarded")
NoFailure == stage # "publishedError"
NoLateReport == ~(stage = "publishedAward" /\ now > decisionAt + 1)
NoSecondFailure == ~(stage = "publishedError" /\ attempt = 2)
NoInvalidRecovery == ~(stage = "ready" /\ prior = {2,3} /\ decisionAt = 3)
NoInvalid == ~(stage = "closed" /\ 2 \in prior /\ decisionAt = 6)
=============================================================================
