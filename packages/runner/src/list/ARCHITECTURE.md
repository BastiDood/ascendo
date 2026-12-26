# Listing

`asc list [globs...]` lists each Pending Case once. A Case is pending when a Harness needs a new agent Session in either Condition. This includes Cases that have never run. A Version Mismatch or regrading alone does not require a new agent Session.

The command applies the selection and reuse rules of `asc run full` without starting Sessions, grading, or writing evidence. A Case is not pending when both Conditions hold the reusable Attempts of a First Wave. An Attempt that still needs a message leaves its Case pending. An Attempt without a needed score at any message counts only when its Evidence is on this machine. A Second Wave depends on scores. The listing cannot predict it. It also runs no Blocking Grader. It assumes that the next Invocation gets the usual temporary directory. An unfinished Attempt counts as ended only when a stored score below one blocked it.
