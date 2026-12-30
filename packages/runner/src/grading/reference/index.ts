import { SESSION_SCHEMA, STEP_SCHEMA } from './schema.ts';

export const REFERENCE = `# Transcript Field Reference

## Session Index

This schema describes the JSON object in \`./+index.json\`.

\`\`\`json
${SESSION_SCHEMA}
\`\`\`

## Transcript Step

This schema describes each line of \`./+transcript.jsonl\`. A step's \`agentId\` identifies the entry in the session index whose \`id\` matches it.

\`\`\`json
${STEP_SCHEMA}
\`\`\`
`;
