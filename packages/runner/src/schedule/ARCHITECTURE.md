# Scheduler

A Role advances one complete Attempt at a time. Every Case of that Role gets the same depth. Choosing extra Runs for a suspected failure would introduce Selective Confirmation. Estimating a batch size from a few early Runs can waste the entire batch after a decisive result. The statistical guarantee permits a decision after each complete Attempt.

## When a Baseline Is Necessary

Targets need both Conditions. For a perfect Canary, even a perfect Baseline cannot show a loss. The Plugin Condition can therefore run alone unless a requirement needs a Baseline. Once any Canary loses credit, every Canary's Baseline catches up before the next decision. A requirement can request the other Condition at the same depth. It cannot increase the number of Attempts.

## Independence from Completion Order

The only facts that expand a request are a complete Attempt without a Verdict and a loss of credit. Neither can be undone by a later completion. Never withdraw a requested Run even if reuse changes which Attempt serves it. A busy Conversation picks up additions when it finishes. No Role speculates past its next decision. Different completion orders therefore request the same work from the same Store.

Roles need not finish together. A decided Role can still supply a prerequisite message to the other Role. That dependency requires the Blocking Graders alone. It does not add a Run to the decided Role.
