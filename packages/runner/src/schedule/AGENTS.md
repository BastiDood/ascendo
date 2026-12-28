# Scheduler

This subsystem decides which Attempts each Case still needs. Read the [subsystem architecture](./ARCHITECTURE.md) before you change when an Attempt starts or when a Role stops.

- Never give the Cases of one Role different numbers of Attempts because of their scores. Extra Runs of the failing ones would bias the Verdict.
- Never let the loop depend on anything besides the Runs. This includes the order in which they end. A decision that another Invocation cannot repeat changes the report of the same Store.
