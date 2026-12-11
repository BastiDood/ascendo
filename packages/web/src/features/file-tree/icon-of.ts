/** The icon of an entry of a file tree. A name that ends with `/` is a directory. It opens when it shows entries. */
export function iconOf(name: string, open: boolean) {
	if (name.endsWith('/')) return open ? 'icon-[lucide--folder-open]' : 'icon-[lucide--folder]';
	return fileIconOf(name.slice(name.lastIndexOf('.')));
}

/** The icon of a file by its extension. Each class is a whole literal for Tailwind. */
function fileIconOf(extension: string) {
	switch (extension) {
		case '.md':
			return 'icon-[lucide--file-text]';
		case '.ts':
		case '.js':
		case '.py':
		case '.sh':
			return 'icon-[lucide--file-code]';
		case '.json':
			return 'icon-[lucide--file-braces]';
		default:
			return 'icon-[lucide--file]';
	}
}
