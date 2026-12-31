import { SESSION_SCHEMA, STEP_SCHEMA } from './schema.ts';

export const REFERENCE = `# Transcript Field Reference

## Session Index

This schema describes the JSON object in each Session's \`+index.json\` under \`+transcripts/+turn-*/\`.

\`\`\`json
${SESSION_SCHEMA}
\`\`\`

## Transcript Step

This schema describes each line of \`+transcript.jsonl\`. Use the index in the same directory to match a step's \`agentId\` to an agent's \`id\`. Resolve blob paths from that directory.

\`\`\`json
${STEP_SCHEMA}
\`\`\`
`;
