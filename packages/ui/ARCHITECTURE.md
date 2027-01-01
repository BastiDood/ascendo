# Shared Presentation

Examples and real reports must give the same meaning to a color, label, or mark. Components accept plain values so the site can illustrate a Role or Verdict without importing evaluation logic. An amber square with a horizontal stroke distinguishes Unavailable Evidence from a measured zero. Amber also marks other incomplete Evidence. An Unavailable Vote can coexist with a passing grade. Orange identifies an Unresolved decision separately from the Evidence that led to it. Both light and dark themes follow the system.

Judge Votes use the same marks as Grader outcomes. A labeled badge starts each row. A divider separates Votes so a rationale that spans several lines stays with its Vote. A User can open the Votes in their original order even when the grade received full credit. This exposes Unavailable Votes that did not decide the result.

A status badge precedes the text it describes. The User can scan the marks down the left edge even when names vary in length. A numeric Change that concludes a comparison has its own position after the two values.

Metric labels, the reference value, and the arrow are muted. The subject uses the ordinary text color. Tables and chart cards put the signed Change in a badge. A higher score and lower resource use are both gains. The sign still shows the direction of the measurement. A requirement has its own Result since a gain can fall short of the limit.

Popovers size to their contents up to the viewport margins. A table that exceeds this space scrolls inside the popover so it cannot widen the page.

Scatter plots keep each Case at its measured coordinates. Translucent marks show where Cases overlap. The point under the pointer or keyboard focus becomes solid. Its target extends beyond the mark so a small dot remains easy to reach. Only the keyboard can reach every Case at identical coordinates.

Reliability uses blue for Any Pass and green for All Pass. Amber marks the difference between the curves. A hollow marker identifies the Baseline. A filled marker identifies the Plugin. When rates coincide, both colors stay visible at the measured coordinate. Hover or keyboard focus reveals the three rates at the same `k` in every panel that reaches it. Keyboard focus takes precedence over a stationary pointer. A positive Mixed rate below the display precision remains distinct from zero.

The plots wrap according to the space their tick labels and controls need. A lone plot on the last row stays centered. A common width limit keeps it comparable to its neighbors. Both curves have the same stroke weight. Concentric markers distinguish an exact tie.

The readings at one `k` share a hover and focus target group. Each reading anchors to its own plot within the Role so wrapping the panels leaves the columns aligned with the data. Only the card in the hovered plot follows the pointer. The other plot keeps its card at the selected column so the User can compare the same `k` without tracking two moving cards. Keyboard navigation and pages without script position each card at the selected column.

Each reading owns its pointer bindings. Solid supplies the plot boundary, hit area, and card through component refs. The browser creates effects that the server never needs. A child scope keeps those effects from changing the hydration keys of the visible elements. Replacing the report releases pointer tracking even when the pointer is still over a card.

## Consumer Compilation

The HTML reporter needs server output. An interactive example also needs browser output. Shipping one compiled version would choose a renderer for both. The `solid` and `default` conditions expose the same sources for consumer compilation. Published `types` let consumers check against declarations without applying their own settings to the source.

Solid and Tailwind are peers. A single runtime preserves reactivity across components. A single stylesheet prevents duplicate base styles. The theme registers the shared classes so a consumer need not know the package installation path.
