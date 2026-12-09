# `@ascendo/core`

Core owns every system that depends on no Harness and no database: discovery of the Suite, the Plugin Copy, the Fake Servers, the Store, grading, scoring, the reports, and the Pins. Adapters reach core only through the interfaces that it exports. Read the [package architecture](./ARCHITECTURE.md) before you change one of these systems.

## Errors

- An error that a suite author can fix extends the base error of core. Any other error is a bug. Never extend the base error for a bug of Ascendo or of an adapter.
- Code that wraps an error passes the original error as `cause`.

## Store

- Write every entry of the Store into the staging directory of the Store and move it into place. A reader must never see an interrupted write. A listing of a Chain must never see one either.
- A key hashes relative paths and contents only. Never put an absolute path, a time, or a machine-local value into a key. Clones on other machines must compute the same keys.
- Scrub the locations of a Session from a call before you serialize it as JSON. JSON doubles every backslash. The spellings of a Windows path would then no longer match.
- Redact the credential of the Harness before the Graders run. The stored grades and rationales must never hold it.

## Locks

- Open a lock file only through SQLite. On POSIX, closing any other handle to it drops the locks of the process.
- Never delete a lock file that someone can still hold. Only `asc clean` deletes the lock files of Chains, under its exclusive lock of the checkout. Nothing deletes the lock file of the checkout.
- Keep a job from waiting for a lock while it holds a lock or a slot. Take the lock of a Chain only after the Turn that it continues recorded.
