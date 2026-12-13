# ANSI Reporter

This package renders a report as terminal lines and renders the progress line of each finished Run. It reads only the report. It shows every fact that each reporter must show. The CLI requires it.

The caller passes the styling. The CLI styles only an output stream that takes color. A pipe and `NO_COLOR` therefore get plain text.

Literal backticks delimit commands, flags, settings, globs, paths, and identifiers in the rendered lines. Raw calls, Tool outputs, Session errors, and Grader rationales keep the text they carry.
