# Conversations

Use a Conversation when a Case needs history beyond what a World can set up (e.g., earlier agent replies or files written by the agent). Each user message in it is a **Turn**. The files live in `+conversations/<conversation>/`:

- `+world.ts` and `+workspace/`: the start state for every first Turn.
- `<turn>.md`: one user message. Set `after: <turn>` in its front matter to follow another message. Only Turns of the same Conversation can be named there. When several Turns follow the same message, the Conversation branches into separate histories. A first Turn can set `plugins` and `servers`. Later ones inherit both from their predecessor.

To continue a Turn, set `after: <conversation>/<turn>` in the front matter of a Case. The Case starts where the Turn left off. It has no `+world.ts`, `+workspace/`, `plugins`, or `servers` of its own. Injected errors still come from the World of the Conversation.

## What a Continuing Case Measures

Ascendo records each Turn once without your plugin and once with it. Every Case that continues from there resumes this single recording. The Case therefore measures how the plugin performs from that point on. It does not cover the other ways the conversation could have gone.

Editing a Turn, its World, or an earlier Turn makes Ascendo record it again and rerun every Case that continues from it.
