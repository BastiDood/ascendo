# Number Formatting

The same value should read the same way on a terminal and a page. Formatting requires neither a host runtime nor a report. Rounding belongs at display time. Using the rounded text for a chart position would move a mark and could hide a small Change.

## Percentages

Rates and Changes distinguish whole percentages from rounded ones.

- A whole percent prints bare, such as `0%`, `50%`, or `100%`. A percent within floating-point error of a whole number counts as whole.
- Any other percent prints rounded. Below 10%, it keeps two fraction digits, such as `1.23%` or `0.00%`. From 10%, it keeps one, such as `12.3%` or `100.0%`. Grader pass rate changes keep both fraction digits at any magnitude so small differences remain visible. A rounded percent thus never looks exact.
- A change carries a sign, such as `+42.9%` or `-2%`. A change of exactly zero prints `0%`.
