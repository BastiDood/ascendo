# Website Source

This directory contains the pages, layouts, and interactive examples of the website.

- Let each parent own the layout of its direct children. Set display, gaps, alignment, margins, and grid placement on the parent. Use child selectors for rules that apply to an individual child. A component can arrange its own padding and contents. Keep it independent of where its caller places it.
- Use container queries for responsive layout. Name the container when the nearest one does not own the decision. Use viewport queries or units only for styles that explicitly depend on the viewport.
- Use `tv` from `tailwind-variants` for class variants. Reserve `switch` for differences in behavior or content.
