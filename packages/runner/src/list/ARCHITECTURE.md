# Listing

`asc list` must identify work that needs an agent Session without running a Grader or spending a Vote. It follows `lite` scheduling as far as stored facts determine the answer. It assumes the stable temporary directory is available. Read a Conversation only on its first request. The checkout lock keeps those facts valid through later Attempts. A skipped Baseline then needs no Store reads.

The first incomplete Attempt bounds the prediction. A missing reply can establish that a Case is pending. A missing score alone cannot. Regrading a stored reply might block the next message or decide the Role. Only a stored Blocking Grader result can establish that an unfinished branch has ended. A Version Mismatch alone costs no Session.
