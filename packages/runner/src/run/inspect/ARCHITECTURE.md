# Inspection of the Store

This subsystem answers which Cases need a Session and which stored files can go. It computes the Chain Keys with the planning pass of `asc run`. It runs no Session and starts no Harness.

## Listing Pending Cases

`asc list [globs...]` lists each Pending Case once. A Case is pending when a Harness needs a new agent Session in either Condition. This includes Cases that have never run. A Version Mismatch or regrading alone does not require a new agent Session.

The command applies the selection and reuse rules of `asc run full` without starting Sessions, grading, or writing evidence. A Case is not pending when both Conditions hold the reusable Attempts of a First Wave. An Attempt that still needs a message leaves its Case pending. An Attempt without a needed score at any message counts only when its Evidence is on this machine. A Second Wave depends on scores. The listing cannot predict it. It also runs no Blocking Grader. It assumes that the next Invocation gets the usual temporary directory. An unfinished Attempt counts as ended only when a stored score below one blocked it.

## Cleaning

`asc clean <kind>` never asks a question. Each kind names one thing to delete. The kinds go from what costs nothing to get back to what costs the most:

| Kind          | Deletes                                                                                                                                                                      |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `logs`        | everything in `.ascendo/+local/` except the Evidence, the Resume Data, and the generated types, each part of a Session without a record, and abandoned temporary directories |
| `unused`      | each Session whose Chain Key `asc run full` of the whole current Suite would not compute and each Session with an unreadable record                                          |
| `superseded`  | those and each Session of a Chain in use that no Attempt of the next `asc run full` would contain                                                                            |
| `transcripts` | the Evidence and the Resume Data of every Session                                                                                                                            |

A plan lists the paths of a kind before anything is deleted. `asc clean list` reads the same plans. It thus shows what a deletion would free. It leaves out the abandoned temporary directories. `logs` names what it keeps. A new directory in `+local/` is therefore cheap to rebuild unless someone lists it.

A temporary directory with a random name holds its own lock file. `logs` deletes a temporary directory of any project when nothing holds its lock.

The operation keeps the Pins and the generated types. Every message of a Case has a Chain in use. A Harness that the configuration no longer lists has no Chain in use.

`superseded` gives up the reuse after a revert to free disk. The operation leaves what the deleted Sessions of a kept Chain observed in `+reached/`. In a shared cache, a deletion reaches the team with the next commit. A Session that a teammate still needs on another branch then runs again there.
