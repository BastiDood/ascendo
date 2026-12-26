import 'node:vfs';

// The Node declarations omit the mount lifecycle added in Node 26.9.
declare module 'node:vfs' {
	interface VirtualFileSystem extends Disposable {
		readonly mount: () => string;
	}
}
