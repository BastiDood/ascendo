# Shared Adapter Operations

`@ascendo/adapter` implements operations used by the Runner and Harness adapters. It uses the contracts of `@ascendo/core`.

## Plugins

The Runner and Harnesses share the parser for Plugin files and front matter. The parser checks syntax and reports failures with the Plugin and path. Each Harness applies its own rules when it interprets the parsed values. The Runner and Codex Harness share an operation that places listed files and links package directories at a destination. The caller chooses how to place each file.

## Recordings

This package replaces the locations of a Session with placeholders in stored text and reverses the replacement for a reader. Each Harness supplies the spellings that it and its tools can write for a path.

The history that continues a Recording keeps its locations. In it, the package replaces only the credential of the Harness.

## Fake Servers and Evidence

The Harness adapters pass validated Tool and Resource data directly to the MCP SDKs. A Harness must treat shared listings and results as read-only.

The Harness adapters share the Zod schemas for database Tools. Each MCP SDK uses those schemas to advertise the Tools and validate calls. The Runner supplies read-only operations only for connected Fake Servers with non-blank schema definitions.

Each Harness normalizes its native evidence once when a Session ends. It can use the shared operations to decode a log, to reduce Tool outputs to known parts, and to resolve a read against the recorded working directory. The Runner owns Session scheduling, Fake Server state, the Store, and Grader execution. Each Harness adapter owns interaction with its SDK.
