# Shared Presentation

Examples and real reports must give the same meaning to a color, label, or mark. Components accept plain values so the site can illustrate a Role or Verdict without importing evaluation logic. A muted square with a horizontal stroke distinguishes Unavailable Evidence from a measured zero. Both light and dark themes follow the system.

Popovers size to their contents up to the viewport margins. A table that exceeds this space scrolls inside the popover so it cannot widen the page.

Scatter plots keep each Case at its measured coordinates. Translucent marks show where Cases overlap. The point under the pointer or keyboard focus becomes solid. Its target extends beyond the mark so a small dot remains easy to reach. Only the keyboard can reach every Case at identical coordinates.

## Consumer Compilation

The HTML reporter needs server output. An interactive example also needs browser output. Shipping one compiled version would choose a renderer for both. The `solid` and `default` conditions expose the same sources for consumer compilation. Published `types` let consumers check against declarations without applying their own settings to the source.

Solid and Tailwind are peers. A single runtime preserves reactivity across components. A single stylesheet prevents duplicate base styles. The theme registers the shared classes so a consumer need not know the package installation path.
