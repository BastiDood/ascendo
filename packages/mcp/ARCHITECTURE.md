# Ascendo MCP Server

Install `@ascendo/mcp` alongside `@ascendo/cli`. Configure the MCP host to start `asc mcp` in the project directory.

One process serves one connection. The SDK selects the protocol revision from the opening exchange. The server identifies itself as `ascendo` with the version of `@ascendo/mcp`. Discovery requires no Suite. The server advertises no tools, resources, or prompts.

Standard input and standard output carry MCP messages. Diagnostics go to standard error. Closing standard input ends the connection.
