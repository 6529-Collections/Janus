------------------------------- MODULE Draw -------------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES stage, now, attempt, publication, terms, used, deadline, prior
vars == <<stage, now, attempt, publication, terms, used, deadline, prior>>
\* One event per evidence position. Events 1..6 are public at their index.
\* The issuer fixes the inputs at 0. Positions can order events in one second.
Events == 1..6
Init == /\ stage = "ready" /\ now = 0 /\ attempt = 0 /\ publication = 0
        /\ terms = {} /\ used = {} /\ deadline = 0 /\ prior = {}
Publish(pair, due) ==
    /\ stage = "ready" /\ attempt < 2
    /\ (now > 0 \/ Fault = "unfixed")
    /\ (\A e \in pair : now < e \/ Fault = "known")
    /\ (pair \cap prior = {} \/ Fault = "known")
    /\ due > now
    /\ stage' = "committed" /\ publication' = now /\ terms' = pair
    /\ deadline' = due /\ attempt' = attempt + 1
    /\ UNCHANGED <<now, used, prior>>
Tick == /\ now < 7 /\ stage \in {"ready","committed"}
        /\ now' = now + 1
        /\ UNCHANGED <<stage, attempt, publication, terms, used, deadline, prior>>
Observe(e) ==
    /\ stage = "committed" /\ e <= now /\ e \notin used
    /\ (e \in terms \/ Fault = "substitute")
    /\ used' = used \cup {e}
    /\ UNCHANGED <<stage, now, attempt, publication, terms, deadline, prior>>
\* The event pair fixes a replay failure in this finite example.
\* The issuer has no choice between failure and success for a given pair.
Outcome == IF terms = {2,4} THEN "failed" ELSE "awarded"
OnTime == \A e \in terms : e <= deadline
Decide ==
    /\ stage = "committed" /\ terms \subseteq used
    /\ (now <= deadline \/ Fault = "late")
    /\ stage' \in {"awarded", "failed"}
    /\ (stage' = Outcome \/ Fault = "choice")
    /\ UNCHANGED <<now, attempt, publication, terms, used, deadline, prior>>
Cancel ==
    /\ (stage = "failed" \/ (stage = "committed" /\ now > deadline))
    /\ (stage = "failed" \/ ~OnTime \/ Fault = "discard")
    /\ stage' = IF attempt < 2 THEN "ready" ELSE "closed"
    /\ prior' = terms /\ used' = {} /\ terms' = {}
    /\ UNCHANGED <<now, attempt, publication, deadline>>
Lapse == /\ stage = "committed" /\ now > deadline /\ OnTime
         /\ stage' = "lapsed"
         /\ UNCHANGED <<now, attempt, publication, terms, used, deadline, prior>>
Retry == /\ Fault = "retry" /\ stage = "failed" /\ stage' = "committed"
         /\ UNCHANGED <<now, attempt, publication, terms, used, deadline, prior>>
Next == Lapse \/ Tick \/ Decide \/ Cancel \/ Retry \/ (\E e \in Events : Observe(e))
        \/ (\E a,b,d \in Events : a < b /\ Publish({a,b},d))
Spec == Init /\ [][Next]_vars
Fixed == attempt > 0 => publication > 0
Future == \A e \in terms : e > publication
Bound == used \subseteq terms
Timely == stage \in {"awarded","failed"} => now <= deadline
Fresh == terms \cap prior = {}
NoRetry == [][stage = "failed" => stage' # "committed"]_vars
Determined == stage \in {"awarded","failed"} => stage = Outcome
NoDiscard == [][(stage = "committed" /\ stage' \in {"ready","closed"}) => ~OnTime]_vars
NoLapse == ~(stage = "lapsed" /\ used = terms)
NoClosure == stage # "closed"
NoBoundary == ~(stage = "awarded" /\ now = deadline)
NoRecovery == ~(attempt = 2 /\ stage = "awarded")
=============================================================================
