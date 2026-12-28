# Cleaning

A cleanup plan is a snapshot. `asc clean list` measures the same plans as deletion so the estimate cannot silently use a different eligibility rule. Pins and generated types survive all levels.

| Kind          | Deletes                                                                                                                                                                      |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `logs`        | everything in `.ascendo/+local/` except the Evidence, the Resume Data, and the generated types, each part of a Session without a record, and abandoned temporary directories |
| `unused`      | each Session whose Chain Key `asc run full` of the whole current Suite would not compute and each Session with an unreadable record                                          |
| `superseded`  | all `unused` Sessions plus Sessions in active Chains that no Attempt of the next `asc run full` would contain                                                                |
| `transcripts` | the Evidence and the Resume Data of every Session                                                                                                                            |

Abandoned temporary directories are outside the size estimate. `logs` can remove one only after establishing that its lock is free. New machine-local outputs are disposable unless explicitly retained.

`unused` preserves alternate histories of a current Chain. `superseded` trades reuse after a revert for space. Removing a Session from a shared checkout can force another branch to rerun after the next commit. `transcripts` preserves grades but removes the ability to reconstruct the reply for fresh grading or continuation.
