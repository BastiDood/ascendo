# Concurrency

This subsystem keeps the commands of one checkout apart with file locks. Read the [subsystem architecture](./ARCHITECTURE.md) before you change a lock, its holder, or the order of operations.

- Open a lock file only through SQLite. On POSIX, closing any other handle to it drops the locks of the process.
- Never delete a lock file that another process can still hold. Only `asc clean` may delete the lock files of Chains. It must hold the exclusive lock of the checkout while it does so. Nothing may delete the lock file of the checkout or the lock files of the temporary directories in `+locks/`.
- Keep a job from waiting for a lock while it holds a lock or a slot. Take the lock of a Chain only after the Turn that it continues recorded.
