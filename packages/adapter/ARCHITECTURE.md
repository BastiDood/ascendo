# Shared Adapter Operations

Discovery and execution must agree on the same Plugin bytes. They share syntax checks and error identity. Only a Harness can decide what valid syntax means for its Runtime. A common parser that also decided which files load would make the more permissive Harness unsafe to reuse.

Two operations need different policies at their boundaries. Copying from a mutable Plugin Source requires independent files. Installing from an immutable Plugin Copy can share bytes. Stored text needs reversible path substitution for every spelling a Harness can emit. Resume Data must preserve history except for credential removal.

A shared MCP contract keeps advertised database Tools consistent with the arguments they accept. Each Harness owns its transport and treats shared listings and results as read-only. A common representation of a Tool result must preserve unknown content as a gap. Discarding it could turn missing Evidence into apparent absence.
