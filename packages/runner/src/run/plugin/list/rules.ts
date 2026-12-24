import ignore from 'ignore';

const TRAILING_SPACES = /(?<!\\) +$/v;

/** What no session of a plugin reads by default at any depth of the plugin. */
const DEFAULTS = ['.git', 'node_modules/', '.DS_Store', 'Thumbs.db'];

/** The patterns that apply to a plugin. The last pattern that matches a path wins. */
interface Layers {
	/** The defaults, then the patterns of each `.gitignore`, outermost first. */
	readonly git: readonly string[];
	/** The patterns of `.ascignore`, which no `.gitignore` overrides. */
	readonly own: readonly string[];
}

/** Every path is POSIX and relative to one base directory below which every ignore file lies. */
export class IgnoreRules {
	readonly #layers: Layers;
	readonly #matcher;

	constructor(layers: Layers) {
		this.#layers = layers;
		// Git folds the case of a path on some systems only. Clones would thus disagree.
		this.#matcher = ignore({ ignoreCase: false }).add([...layers.git, ...layers.own]);
	}

	/** These rules with the patterns of a deeper `.gitignore`. */
	extend(git: readonly string[]) {
		return git.length === 0
			? this
			: new IgnoreRules({ ...this.#layers, git: [...this.#layers.git, ...git] });
	}

	ignoresFile(path: string) {
		return this.#matcher.ignores(path);
	}

	ignoresDirectory(path: string) {
		return this.#matcher.ignores(`${path}/`);
	}
}

/** What decides which files of a plugin count besides the ignore files in the plugin. */
export interface PluginPatterns {
	/** The patterns of each `.gitignore` above the plugin, outermost first. */
	readonly outer: readonly string[];
	/** The patterns of `.ascignore`. */
	readonly own: readonly string[];
}

/** The rules at the root of the plugin in the directory `plugin`. */
export function rulesFor(plugin: string, { outer, own }: PluginPatterns) {
	const git = DEFAULTS.map(pattern => rebase(pattern, plugin));
	if (!ignoresPlugin(plugin, outer)) git.push(...outer);

	return new IgnoreRules({ git, own });
}

/** Git tracks no file of a plugin that it ignores as a whole, such as build output. */
function ignoresPlugin(plugin: string, outer: readonly string[]) {
	return outer.length > 0 && new IgnoreRules({ git: outer, own: [] }).ignoresDirectory(plugin);
}

/** The patterns of an ignore file in `directory`, as patterns of the base directory. */
export function patternsOf(text: string, directory: string) {
	const unmarked = text.startsWith('\uFEFF') ? text.slice(1) : text;
	return unmarked
		.replaceAll('\r\n', '\n')
		.split('\n')
		.filter(line => !line.startsWith('#'))
		.map(line => line.replace(TRAILING_SPACES, ''))
		.filter(pattern => !isEmptyPattern(pattern))
		.map(pattern => rebase(pattern, directory));
}

/** A pattern with no path after its `!` and its leading `/`, which matches nothing. */
function isEmptyPattern(pattern: string) {
	switch (pattern) {
		case '':
		case '!':
		case '/':
		case '!/':
			return true;
		default:
			return false;
	}
}

/** Only a pattern with a slash before its end is relative to the directory of its file. */
function rebase(pattern: string, directory: string) {
	const negation = pattern.startsWith('!') ? '!' : '';
	const body = pattern.slice(negation.length);
	const slash = body.indexOf('/');
	const depth = slash === -1 || slash === body.length - 1 ? '**/' : '';
	const base = directory === '' ? '/' : `/${escape(directory)}/`;
	return `${negation}${base}${depth}${body.startsWith('/') ? body.slice(1) : body}`;
}

function escape(path: string) {
	return path.replaceAll(/[\\*?\[\]]/gv, String.raw`\$&`);
}
