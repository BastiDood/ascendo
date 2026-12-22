# Ascendo Runner

This package executes Invocations and owns the Store, reports on disk, and Pins. Read [the architecture](./ARCHITECTURE.md) before changing an operation or its artifacts.

- Scope commits as `runner`.
- Each discovery needs a fresh module cache. Never reuse a worker between Invocations.
- Keep checkout locks out of worker messages. The operation that acquires a lock owns it through the last write.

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
- Keep the temporary directory of a project at the same path across Invocations. The recorded history of a Turn names files in it. A Session that continues the Turn could not find them at another path.
- A key hashes relative paths and contents only. Never put an absolute path, a time, or a machine-local value into a key. Clones on other machines must compute the same keys.
- Replace the locations of a Session in a call before you serialize it as JSON. JSON doubles every backslash. The spellings of a Windows path would then no longer match.
- Replace directories, names, and the credential of the Harness only in text that Ascendo writes. Never inspect or rewrite a Workspace file or a database to protect data. Never exempt a value that looks public.
- Redact the credential in what the Harness reports before the Graders run. A stored rationale must never hold it.

## Locks

- Open a lock file only through SQLite. On POSIX, closing any other handle to it drops the locks of the process.
- Never delete a lock file that another process can still hold. Only `asc clean` may delete the lock files of Chains. It must hold the exclusive lock of the checkout while it does so. Nothing may delete the lock file of the checkout or the lock files of the temporary directories in `+locks/`.
- Keep a job from waiting for a lock while it holds a lock or a slot. Take the lock of a Chain only after the Turn that it continues recorded.
