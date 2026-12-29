# Public Site

The site at [ascendo.run](https://ascendo.run/) teaches Suite authors how to act on a report. The CLI skills address agents that can inspect stored Evidence. The site presents the same advice through examples. Practical guidance and statistical derivations have separate audiences. The Math owns assumptions, calibration, and sources.

## Content and Navigation

Examples and prose wrap according to the space their contents need. The navigation switches between sidebars and collapsible sections according to the width available to the documentation. This keeps both sets of links reachable when the article has little space beside it.

Each route must work on a direct visit as well as through client navigation. Documentation lives under `/docs/<slug>/`. A page's `title` and `description` also supply its preview. Its `section` and `order` determine both sidebar and adjacent-page navigation. Rejecting missing or unknown metadata prevents the two views from drifting.

Astro renders static pages and shared components at build time. Native MathML, CSS diagram controls, and ordinary popovers work without hydration. Wide tables and formulas scroll independently to preserve surrounding prose. The sample report hydrates when visible. Its Reliability readings release pointer tracking when the reader navigates away.

Examples with changing calculations use Solid islands. The Verdict explorer duplicates statistical parameters because the Runner exposes no browser contract for them. A change to those parameters can leave a convincing but incorrect demonstration.

## Deployment and Analytics

Cloudflare serves static assets without application code. CI checks the site before publishing. Only `main` deploys through the `production` environment. Serialized deployments avoid cancelling an upload midway. The deployment needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

Analytics is optional at build time. The deployment environment cannot supply `POSTHOG_API_KEY` to the earlier build. Forks can build without it. When present, anonymous page views include client navigations and pass through `https://x.ascendo.run` to the US PostHog service.
