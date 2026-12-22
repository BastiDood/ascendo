# Shared Adapter Operations

`@ascendo/adapter` implements operations used by the Runner and Harness adapters. It uses the contracts of `@ascendo/core`.

## Plugins

The Runner and Harnesses share the parser for Plugin files and front matter. The parser checks syntax and reports failures with the Plugin and path. Each Harness applies its own rules when it interprets the parsed values. The Runner and Codex Harness share an operation that places listed files and links package directories at a destination. The caller chooses how to place each file.

## Session Directories

Both Harnesses set `TMPDIR`, `TMP`, and `TEMP` to `+tmp/` in the Session home. Each Vote gets a unique directory below `+tmp/` because Votes share a home. The Runner removes each Vote directory when the Vote ends. It removes the temporary directory of an agent Session with the home. The variables guide programs that use them. The sandbox controls access to other paths.

## Recordings

The Runner replaces the locations of a Session with placeholders before it stores text that a reader can see on another machine. Each Harness supplies the aliases that it and its tools can write for a path. A reader puts the directories of its own user and project back.

The history that continues a Recording is an exception. The Runner stores it as the Harness wrote it. Any change in it would cost the reasoning and the cached prefix. It therefore never leaves its machine. The Runner and Harnesses share the replacement for the Harness credential in stored text.

## Fake Servers and Evidence

The Harness adapters copy Tool and Resource values into the wire shapes that their MCP SDKs accept. Each Harness normalizes its native evidence once when a Session ends. It can use the shared operations to decode a log, to reduce Tool outputs to known parts, and to resolve a read against the recorded working directory. The Runner owns Session scheduling, Fake Server state, the Store, and Grader execution. Each Harness adapter owns interaction with its SDK.
