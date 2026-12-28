------------------------------- MODULE Draw -------------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES stage, now, attempt, publication, terms, used, deadline, prior, permits
vars == <<stage, now, attempt, publication, terms, used, deadline, prior, permits>>
\* One event per evidence position. Events 1..6 are public at their index.
\* The issuer fixes the inputs at 0. Positions can order events in one second.
Events == 1..6
Init == /\ permits \in BOOLEAN /\ stage = "ready" /\ now = 0 /\ attempt = 0 /\ publication = 0
        /\ terms = {} /\ used = {} /\ deadline = 0 /\ prior = {}
Publish(pair, due) ==
    /\ stage = "ready" /\ attempt < 2
    /\ (now > 0 \/ Fault = "unfixed")
    /\ (\A e \in pair : now < e \/ Fault = "known")
    /\ (pair \cap prior = {} \/ Fault = "known")
    /\ due > now
    /\ stage' = "committed" /\ publication' = now /\ terms' = pair
    /\ deadline' = due /\ attempt' = attempt + 1
    /\ UNCHANGED <<now, used, prior, permits>>
Tick == /\ now < 8 /\ stage \in {"ready","committed","awarded","failed"}
        /\ now' = now + 1
        /\ UNCHANGED <<stage, attempt, publication, terms, used, deadline, prior, permits>>
Observe(e) ==
    /\ stage = "committed" /\ e <= now /\ e \notin used
    /\ (e \in terms \/ Fault = "substitute")
    /\ used' = used \cup {e}
    /\ UNCHANGED <<stage, now, attempt, publication, terms, deadline, prior, permits>>
\* The event pair fixes a replay failure in this finite example.
\* The issuer has no choice between failure and success for a given pair.
Outcome == IF terms = {2,4} THEN "failed" ELSE "awarded"
OnTime == \A e \in terms : e <= deadline
Decide ==
    /\ stage = "committed" /\ terms \subseteq used
    /\ (now = deadline \/ (Fault = "late" /\ now > deadline))
    /\ stage' \in {"awarded", "failed"}
    /\ (stage' = Outcome \/ Fault = "choice")
    /\ UNCHANGED <<now, attempt, publication, terms, used, deadline, prior, permits>>
Report ==
    /\ stage \in {"awarded", "failed"} /\ now <= deadline + 1
    /\ stage' = "reported"
    /\ UNCHANGED <<now, attempt, publication, terms, used, deadline, prior, permits>>
Cancel ==
    /\ stage = "committed" /\ now > deadline
    /\ (~OnTime \/ Fault = "discard")
    /\ stage' = IF attempt < 2 /\ (permits \/ Fault = "policy") THEN "ready" ELSE "closed"
    /\ prior' = terms /\ used' = {} /\ terms' = {}
    /\ UNCHANGED <<now, attempt, publication, deadline, permits>>
Lapse == /\ (stage = "committed" \/ stage \in {"awarded","failed"})
         /\ now > deadline + 1 /\ OnTime
         /\ stage' = "lapsed"
         /\ UNCHANGED <<now, attempt, publication, terms, used, deadline, prior, permits>>
Retry == /\ Fault = "retry" /\ stage = "failed" /\ stage' = "ready"
         /\ UNCHANGED <<now, attempt, publication, terms, used, deadline, prior, permits>>
Next == Lapse \/ Tick \/ Decide \/ Report \/ Cancel \/ Retry \/ (\E e \in Events : Observe(e))
        \/ (\E a,b,d \in Events : a < b /\ Publish({a,b},d))
Spec == Init /\ [][Next]_vars
Fixed == attempt > 0 => publication > 0
Future == \A e \in terms : e > publication
Bound == used \subseteq terms
Fresh == terms \cap prior = {}
Determined == stage \in {"awarded","failed"} => stage = Outcome
Policy == attempt = 2 => permits
Timely == [][(stage = "committed" /\ stage' \in {"awarded","failed"}) => now = deadline]_vars
NoRetry == [][(stage \in {"awarded","failed"}) => ~(stage' \in {"ready","committed"})]_vars
NoDiscard == [][(stage = "committed" /\ stage' \in {"ready","closed"}) => ~OnTime]_vars
NoLapse == ~(stage = "lapsed" /\ used = terms /\ Outcome = "awarded")
NoClosure == ~(stage = "closed" /\ attempt = 2)
NoBoundary == ~(stage = "reported" /\ now = deadline + 1)
NoRecovery == ~(attempt = 2 /\ stage = "reported" /\ Outcome = "awarded")
NoFailure == ~(stage = "reported" /\ Outcome = "failed")
=============================================================================
