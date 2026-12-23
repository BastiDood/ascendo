# Web

This package is the public site of Ascendo at `https://ascendo.run/`. Astro renders it to static files. It has a landing page and the docs. The docs adapt the Agent Skills of the CLI for humans. The components of `@ascendo/ui` demonstrate the report with sample values.

## Routes

- `/` is the landing page. A sample report shows the Verdict, Cases, and charts of the selected Role. A file tree and two prompts show how Cases branch from a Turn. A timeline walks through the quickstart.
- `/docs/` compares the runs of a sample Case with and without the plugin. It lists every page by section.
- `/docs/<slug>/` is one page of the docs. Its slug is the name of its folder. Headings supply the page outline. Adjacent pages follow the order of the sidebar. The docs grid sits between the site header and the full-width footer. The Quickstart selects the install command and configuration together. Suite Design and Verdicts end with their derivations.
- `/sitemap-index.xml` and `/robots.txt` let crawlers find every page.

Every route ends in a slash. The site navigates between pages on the client. Each page also loads on its own. The header stays at the top of the viewport. A link to another origin opens in a new tab.

## Content

Each page of the docs is one MDX file in a folder of its own. Its front matter holds exactly these keys:

| Key           | Meaning                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------ |
| `title`       | The heading of the page and the title of its link previews.                                |
| `description` | One sentence under the heading. Link previews and search engines show it.                  |
| `section`     | One of `Getting Started`, `Writing Suites`, `Reading Results`, `Plugins`, and `Reference`. |
| `order`       | The place of the page within its section.                                                  |

The sidebar lists the sections in that order and the pages of each by `order`. A front matter key that is missing or unknown fails the build.

## Markdown

Satteri compiles each page. Its plugins extend Markdown:

- **Math:** LaTeX between `$` signs or in a `$$` block becomes native MathML at build time. The page loads no script or stylesheet for it. A wide formula scrolls on its own.
- **Tables:** a wide table scrolls on its own.
- **Callouts:** a blockquote that opens with `[!NOTE]`, `[!TIP]`, `[!INFO]`, `[!WARNING]`, or `[!DANGER]` becomes an aside. A title may follow the marker.
- **Footnotes:** a rule separates the footnotes from the page.
- **Links:** a link to another origin opens in a new tab.
- **Images:** every image loads lazily.

A page draws a layout of files as a file tree. An entry whose name ends with `/` is a directory. Any other entry is a file. A directory shows every entry that it holds. Nothing collapses. An entry may link to the page that covers it and carry a note.

The typography plugin of Tailwind styles the prose. Its colors read the tokens of the theme of `@ascendo/ui`. The prose therefore follows the system theme as the components do. Inline code shows as a bordered box without backticks.

## Diagrams

The guides introduce their examples independently. Radio controls and CSS switch between related diagrams without a client script.

- Cases compares independent starting states with shared and nested Turns. Fake Servers follows a Tool call through success, a Tool error, and a handler exception.
- Verdicts shows how the paired and Newcombe intervals contribute to the final interval. Reports compares distributions of Cases across root Recordings and shows how each Condition compares with the Pin.
- Cache Reuse shows how the Store groups evidence by agent runtime, Chain, and Attempt. It lets the reader choose an edit to compare Recordings, Sessions, grades, and Votes across both Conditions. A timeline shows how reverting an edit can recover earlier Attempts. Tabs show the committed files of each level of sharing and what a teammate pays. Other tabs show what each cleanup deletes.

## Islands

A page renders the components of `@ascendo/ui` on the server. A component without a client directive ships as static HTML. Its popovers work without a script. The interactive demos are Solid islands of this package. Each holds its own signals and composes the components of `@ascendo/ui`:

- The Verdict explorer moves the mean difference and the width of an interval. It shows the Verdict of a Target or a Canary and `detectable`.
- The precision explorer varies the Runs per Case. It plots how the interval narrows as the Cases grow.
- The partial credit demo shows how a Run Score moves the mean score and the pass rate differently.
- The budget explorer compares ways to distribute a fixed number of Runs across Cases as the variation between and within Cases changes.
- The grading calculator shows how weights and `zeroOnFailure` affect the Run Score. Zero Tolerance demonstrates `enforcement.plugin.maxFailureRate` on one Plugin Run.
- The comparison of Grader pass rates varies the current Baseline and Plugin pass counts against a fixed Pin. It shows which requirements fail as the Plugin Effect changes.

Besides the islands, a page ships only the client router of Astro, its prefetching, and PostHog. Every page links the same stylesheet. A navigation therefore keeps every width.

## Deployment

The build writes the static site to `dist/`. A Cloudflare Worker without a script serves it as static assets on the custom domain `ascendo.run`.

CI checks and builds the site on every event. Only a run on `main` uploads the build and deploys it. A push and a manual dispatch both qualify. The deployment runs in the `production` environment of GitHub. It needs two secrets:

| Secret                  | Meaning                                                          |
| ----------------------- | ---------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | An API token that may edit the Workers of the account.           |
| `CLOUDFLARE_ACCOUNT_ID` | The account that holds the Worker and the zone of `ascendo.run`. |

One deployment runs at a time. A run on `main` is never cancelled. Its deployment thus never stops halfway.

## Analytics

A production build with the `POSTHOG_API_KEY` of the project loads PostHog on every page. A build without it ships no analytics. PostHog records a page view on every navigation, client-side ones included. Every visitor stays anonymous. The SDK sends its events through the reverse proxy at `https://x.ascendo.run` to the US cloud of PostHog.

The build of CI reads the key from a repository secret of the same name. The `production` environment does not reach the build. A pull request from a fork thus builds without analytics.
