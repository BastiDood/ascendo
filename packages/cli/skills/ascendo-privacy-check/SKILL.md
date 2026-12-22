---
name: ascendo-privacy-check
description: Finds credentials, personal data, and internal names in stored Ascendo transcripts, logs, and reports. Use before any of them leaves the user's machine (e.g., adding `.ascendo/` to version control, attaching a log to an issue, or publishing a report), when the user asks whether they are safe to share, or when one of them turns out to hold such data.
---

# Check for Private Data

Load `Skill(ascendo-glossary)` for the terms and the file contract.

Stored evidence quotes the agent, the tools, and the Graders. In the text that it writes, Ascendo replaces known directories, the user name, the host name, and the credential of the Agent Runtime with placeholders. It never changes a database or a file that the agent wrote. It cannot recognize any other private data. Most channels keep a copy that nobody can take back. Check before the evidence leaves the machine.

1. **Find what would leave the machine.** Ask how the user shares it if that is unclear.
   - For version control, read `.ascendo/.gitignore`. If it ignores `/+cache/**/+evidence/`, only scores, names, models, and costs are shared. Otherwise, every new file below `.ascendo/+cache/` counts.
   - For a report or an HTML page, check the whole file. It quotes rationales, errors, and tool calls.
   - Raw logs in `.ascendo/+local/+logs/` hold the most. Never share one without this check.
2. **Search it.** In each `+evidence/` directory, read `+transcript.jsonl`, `+evidence.json`, `+details.json`, `+scores/`, and `+workspace/`. Include `+databases/` and `+blobs/` when the Suite uses real data. Look for:
   - **Credentials:** API keys, tokens, private keys, connection strings, and URLs with a password.
   - **People:** names, email addresses, phone numbers, and customer or account IDs that do not come from the Suite.
   - **Internal systems:** host names, private URLs, IP addresses, and names of private projects.
3. **Compare with the Suite.** Data from `+world.ts`, `+workspace/`, and prompts is usually made up. Ask the user if it looks real. Whoever has the Suite already has it.
4. **Report without repeating the value.** Give the file, the kind of data, and its likely source. Never print a credential. Say so when you find nothing. Name what you did not check.

## Fix a Finding

- **It has not left the machine.** Ask for authorization to delete the `+evidence/` directory of that Run. Its scores stay reusable. Then remove the source (e.g., a fixture, a tool result, or a file that the agent could read). The next Run stays clean.
- **It has left the machine.** Tell the user to revoke an exposed credential first. Deleting the file does not undo the exposure. The channel or another person can still have a copy. Removing it from there needs authorization.
- **It will happen again.** Recommend `asc sync --share results` in the `prepare` script. Version control then takes every score and no quoted text.
