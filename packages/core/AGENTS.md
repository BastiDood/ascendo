# `@ascendo/core`

Core owns every system that depends on no Harness and no database: discovery of the Suite, the Plugin Copy, the Fake Servers, the Store, grading, scoring, the reports, and the Pins. Adapters reach core only through the interfaces that it exports. Read the [package architecture](./ARCHITECTURE.md) before you change one of these systems.

- Scope the commits of this package as `core`.

## Fake Servers

- Trust the stateless handler and Resource reader contract. Do not freeze shared catalogs or copy them for each Session. Suite code keeps shared mutable state in the Session database. Validate Suite results and give each SDK its own copies of Resource listings and read results.

## Errors

- An error that a suite author can fix extends the base error of core. Any other error is a bug. Never extend the base error for a bug of Ascendo or of an adapter.
- Code that wraps an error passes the original error as `cause`.

## Store

- Write every entry of the Store into the staging directory of the Store and move it to a path that does not exist yet. A reader must never see an interrupted write. A listing of a Chain must never see one either.
- Move an entry of the Store only through the `move` of `#run/files.ts`. It retries through `graceful-fs`. Windows Defender holds new files open for a moment. A plain `rename` of their directory then fails with `EPERM`.
- Replace or delete an entry only under a lock that every reader of the entry takes. Move the old entry into the staging directory first. Windows refuses to move a directory that holds an open file.
- Never replace an entry that something reads without a lock, such as a plan. Give the new content a new key instead.
- A key hashes relative paths and contents only. Never put an absolute path, a time, or a machine-local value into a key. Clones on other machines must compute the same keys.
- Scrub the locations of a Session from a call before you serialize it as JSON. JSON doubles every backslash. The spellings of a Windows path would then no longer match.
- Redact the credential of the Harness before the Graders run. The stored grades and rationales must never hold it.

## Locks

- Open a lock file only through SQLite. On POSIX, closing any other handle to it drops the locks of the process.
- Never delete a lock file that someone can still hold. Only `asc clean` deletes the lock files of Chains, under its exclusive lock of the checkout. Nothing deletes the lock file of the checkout.
- Keep a job from waiting for a lock while it holds a lock or a slot. Take the lock of a Chain only after the Turn that it continues recorded.
