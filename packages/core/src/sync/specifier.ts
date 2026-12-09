import { posix } from 'node:path';

interface Affix {
	readonly prefix: string;
	readonly suffix: string;
}

/** A subpath import without a wildcard, such as `"#db": "./src/db.ts"`. */
interface ExactImport {
	readonly kind: 'exact';
	readonly key: string;
	readonly target: string;
}

/** A subpath import with one wildcard in the key and one in the target, such as `"#evals/*": "./evals/*"`. */
interface PatternImport {
	readonly kind: 'pattern';
	readonly key: Affix;
	readonly target: Affix;
}

export type SubpathImport = ExactImport | PatternImport;

/**
 * Parses the string targets of the `imports` field from the namespace of an imported `package.json`.
 * Drops conditional targets and entries that cannot map a file back to a specifier.
 */
export function parseImports(namespace: unknown) {
	if (typeof namespace !== 'object' || namespace === null || !('default' in namespace)) return [];

	const manifest = namespace.default;
	if (typeof manifest !== 'object' || manifest === null || !('imports' in manifest)) return [];

	const field = manifest.imports;
	return typeof field !== 'object' || field === null
		? []
		: Object.entries(field).reduce<SubpathImport[]>((parsed, [key, target]) => {
				if (typeof target === 'string') {
					const entry = parseImport({ key, target });
					if (typeof entry !== 'undefined') parsed.push(entry);
				}
				return parsed;
			}, []);
}

interface ImportEntry {
	readonly key: string;
	readonly target: string;
}

/** The parsed form of one entry. Absent when the wildcards of the key and the target differ or exceed one. */
function parseImport({ key, target }: ImportEntry): SubpathImport | undefined {
	const keyWildcards = countWildcards(key);
	const targetWildcards = countWildcards(target);

	if (keyWildcards !== targetWildcards) return;

	switch (keyWildcards) {
		case 0:
			return { kind: 'exact', key, target };
		case 1:
			return { kind: 'pattern', key: toAffix(key), target: toAffix(target) };
	}
}

function countWildcards(text: string) {
	const { length } = text.split('*');
	return length - 1;
}

/** Splits `text`, which contains exactly one wildcard, around it. */
function toAffix(text: string) {
	const star = text.indexOf('*');
	return { prefix: text.slice(0, star), suffix: text.slice(star + 1) };
}

export interface SpecifierQuery {
	/** Parsed subpath imports of the project. */
	readonly imports: readonly SubpathImport[];
	/** Module path, POSIX and relative to the project root. */
	readonly file: string;
	/** Directory of the importing file, POSIX and relative to the project root. */
	readonly from: string;
}

interface Match {
	readonly specifier: string;
	readonly weight: number;
}

/** The subpath import that covers `file` most specifically, or else a relative path from `from`. */
export function toSpecifier({ imports, file, from }: SpecifierQuery) {
	const target = `./${file}`;
	const matches = imports.reduce<Match[]>((found, entry) => {
		const match = matchImport(entry, target);
		if (typeof match !== 'undefined') found.push(match);
		return found;
	}, []);
	const [best] = matches.sort(({ weight: a }, { weight: b }) => b - a);
	if (typeof best !== 'undefined') return best.specifier;

	const relative = posix.relative(from, file);
	return relative.startsWith('.') ? relative : `./${relative}`;
}

/** The specifier that `entry` gives `target`. Absent when `entry` does not cover `target`. */
function matchImport(entry: SubpathImport, target: string) {
	if (entry.kind === 'exact') {
		if (entry.target === target) {
			return { specifier: entry.key, weight: Number.POSITIVE_INFINITY };
		}
		return;
	}

	const { prefix, suffix } = entry.target;
	const covers =
		target.length >= prefix.length + suffix.length &&
		target.startsWith(prefix) &&
		target.endsWith(suffix);
	if (!covers) return;

	const captured = target.slice(prefix.length, target.length - suffix.length);
	return {
		specifier: `${entry.key.prefix}${captured}${entry.key.suffix}`,
		weight: prefix.length,
	};
}
