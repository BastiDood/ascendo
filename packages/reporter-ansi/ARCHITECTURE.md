# Terminal Reports

Progress is incremental. The final report groups findings across Runs. A reader of a pipe or a terminal with `NO_COLOR` must be able to distinguish a failed requirement, missing Evidence, and a descriptive Drop without styling. The caller decides whether each stream supports color.

- Put actionable failures and Unresolved Evidence before Score Drops. Preserve Case ID order within each Role so two outputs can be compared. Keep the Case scores visible even when errors prevent a Verdict.
- Show passes over Counted Runs and bracket signed Changes. Separate confirmed failures from Unavailable and interrupted Attempts. A possible rate range avoids implying that every unknown was a failure. Missing observations leave a blank cell. A Change rounded to zero is neutral.
- Summarize continuation rates for both Conditions. Detailed Blocking Grader reasons matter most for Plugin Runs. A Blocked Baseline Target appears only in the continuation table. It cannot by itself fail the command.
- Group warnings without losing the calls or output that caused them. Literal backticks identify commands, settings, paths, and IDs. Quoted output, errors, and rationales retain their original text.
