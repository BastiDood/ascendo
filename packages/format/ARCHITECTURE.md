# Format

This package turns the numbers of a report into the text that every reporter shows: rates, changes of rates, counts, dollars, and durations. Each reporter formats a number the same way. It knows nothing of a report. It needs neither Node nor a browser.

## Percentages

A rate and a change of rates print as percentages by one rule:

- A whole percent prints bare, such as `0%`, `50%`, or `100%`. A percent within floating-point error of a whole number counts as whole.
- Any other percent prints rounded to 3 digits. Below 10%, it keeps two fraction digits, such as `1.23%` or `0.00%`. From 10%, it keeps one, such as `12.3%` or `100.0%`. A rounded percent thus never looks exact.
- A change carries a sign, such as `+42.9%` or `-2%`. A change of exactly zero prints `0%`.
- The HTML reporter uses the same rule for Plugin Effect. The ANSI reporter shows Grader pass rate changes with two decimal places such as `+1.00%` or `0.00%`. A change that rounds to zero has neutral styling. A pass count shows passes over Runs such as `0/3`. The ANSI reporter marks a missing sample with `-`.

## Shipping

In the workspace, the package exports its source. The published package exports its build output. The UI package and both reporters depend on it.
