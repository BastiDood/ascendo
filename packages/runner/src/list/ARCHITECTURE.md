# Listing

`asc list [globs...]` lists each Pending Case once. A Case is pending when a Harness needs a new agent Session in either Condition. This includes Cases that have never run. A Version Mismatch or regrading alone does not require a new agent Session.

The command follows the Scheduler of `asc run lite` over the Store alone. It starts no Session, grades nothing, and writes nothing:

- The first Attempt that the Store cannot finish ends the listing. Its Cases are pending. The scores of a new Session could change what comes after it.
- A stored reply without a needed score also ends the listing. This includes the score of a Blocking Grader on an earlier reply. Its Case is not pending because `asc run` only grades the reply again. The new score can still ask for more Attempts.
- It runs no Blocking Grader. An unfinished Attempt counts as ended only when a stored score below one blocked it.
- It assumes that the next Invocation gets the usual temporary directory.
