import Origin
import Preparation
import Inventory
import Output
import Coverage
import Policy

#print axioms Janus.execute
#print axioms Janus.listed_split
#print axioms Janus.round_order
#print axioms Janus.paid_exact
#print axioms Janus.rounds_settle
#print axioms Janus.capped_split_settles
#print axioms Janus.table_unique
#print axioms Janus.ranked_sorted
#print axioms Janus.filter_exact
#print axioms Janus.time_bounds
#print axioms Janus.tick_bounds
#print axioms Janus.remainder_order
#print axioms Janus.bonus_prefix
#print axioms Janus.participation_bound
#print axioms Janus.streak_reset
#print axioms Janus.absent_unchanged
#print axioms Janus.deterministic
#print axioms Janus.accepted_safe
#print axioms Janus.evaluation_safe
#print axioms Janus.unique_mem
#print axioms Janus.unique_once
#print axioms Janus.credit_conserves
#print axioms Janus.empty_successor
#print axioms Janus.dated_ignores_static
#print axioms Janus.split_exact
#print axioms Janus.constrained_exact
#print axioms Janus.redistribute_bound
#print axioms Janus.saturation_paid
#print axioms Janus.rounds_band
#print axioms Janus.ledger_balance
#print axioms Janus.ledger_ceiling
#print axioms Janus.ledger_total
#print axioms Janus.ledger_budget
#print axioms Janus.rounds_exact
#print axioms Janus.rounds_fair
#print axioms Janus.maximum
#print axioms Janus.certified
#print axioms Janus.draw_valid
#print axioms Janus.draw_weight
#print axioms Janus.tick_exact
#print axioms Janus.observe_exact
#print axioms Janus.metric_exact
#print axioms Janus.history_bounds
#print axioms Janus.uncapped_split_settles
#print axioms Janus.draw_accepted
#print axioms Janus.draw_rejected
#print axioms Janus.draw_count
#print axioms Janus.limit_malformed
#print axioms Janus.limit_omitted
#print axioms Janus.stock_conservation
#print axioms Janus.releases_exact
#print axioms Janus.book_capacity
#print axioms Janus.ledger_phase_rows
#print axioms Janus.ledger_phase_balance
#print axioms Janus.ledger_phase_unique
#print axioms Janus.limit_success
#print axioms Janus.stock_missing
#print axioms Janus.stock_spelling
#print axioms Janus.stock_range
#print axioms Janus.stock_malformed
#print axioms Janus.serialized_allocations
#print axioms Janus.limit_reads
#print axioms Janus.limits_read
#print axioms Janus.execute_bounds
#print axioms Janus.certified_of_tight
#print axioms Janus.serialized_grants
#print axioms Janus.digit_roundtrip
#print axioms Janus.digits_roundtrip
#print axioms Janus.decimal_roundtrip
#print axioms Janus.amount_roundtrip
#print axioms Janus.decode_allocation
#print axioms Janus.decode_grant
#print axioms Janus.json_items
#print axioms Janus.awarded_sum
#print axioms Janus.grant_caps
#print axioms Janus.execute_accounting
#print axioms Janus.finish_members
#print axioms Janus.round_members
#print axioms Janus.split_members
#print axioms Janus.award_members
#print axioms Janus.guard_passes
#print axioms Janus.guard_transparent
#print axioms Janus.fold_transparent
#print axioms Janus.step_effect
#print axioms Janus.grant_exact
#print axioms Janus.checked_valid
#print axioms Janus.eligible_fold
#print axioms Janus.execute_eligible
#print axioms Janus.step_trace
#print axioms Janus.fold_trace
#print axioms Janus.evaluation_trace
#print axioms Janus.execute_trace
#print axioms Janus.account_bad_capacity
#print axioms Janus.account_bad_committed
#print axioms Janus.account_reconcile
#print axioms Janus.account_range
#print axioms Janus.later_ignored
#print axioms Janus.last_effective
#print axioms Janus.checked_execution
#print axioms Janus.calendar_owner
#print axioms Janus.record_entrants
#print axioms Janus.record_awards

-- A cap alone cannot authorize a recipient outside the input table.
open Janus
private def emptyMachine : Machine 1 1 := ⟨[], [], .empty, [], by simp⟩
private def singleCap := Lean.Json.mkObj [("cap", .str "1")]
#guard conforms emptyMachine singleCap ⟨"g", "early", 1, []⟩
#guard !(conforms emptyMachine singleCap ⟨"g", "early", 1, [("outsider", 1)]⟩)
#print axioms Janus.grant_round_rows
#print axioms Janus.split_rows
#print axioms Janus.draw_rows_aux
#print axioms Janus.draw_rows
#print axioms Janus.step_exact_effect
#print axioms Janus.exact_effects
#print axioms Janus.execute_effects
#print axioms Janus.ordered_rounds
#print axioms Janus.ordered_split
#print axioms Janus.match_rows
#print axioms Janus.route_subjects
#print axioms Janus.route_origin
#print axioms Janus.names_json
#print axioms Janus.winner_member
#print axioms Janus.fields_covered
#print axioms Janus.execute_covered
#print axioms Janus.bundle_conserves
#print axioms Janus.bundle_atomic
#print axioms Janus.preference_dominates
#print axioms Janus.best_portfolio
#print axioms Janus.share_bounds
#print axioms Janus.acceptance_preserves
#print axioms Janus.expiry_precedes_acceptance
#print axioms Janus.no_blocking_pair
#print axioms Janus.choose_feasible
#print axioms Janus.close_exact
#print axioms Janus.close_preserves_receipts
#print axioms Janus.close_idempotent
#print axioms Janus.no_repeated_credit
