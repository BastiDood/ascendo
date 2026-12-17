import type { styleText } from 'node:util';

import { max } from 'd3-array';

type Format = Parameters<typeof styleText>[0];

/** Styles a piece of text; `main.ts` passes `styleText` for stdout, which drops the style when stdout has no colors. */
export type Paint = (format: Format, text: string) => string;

export const GAP = '  ';

export interface Cell {
	readonly text: string;
	/** Absent for plain text. */
	readonly format?: Format;
}

interface Table {
	readonly header: readonly string[];
	/** Number columns align right, so that their digits line up. */
	readonly numeric: readonly boolean[];
	readonly rows: readonly (readonly Cell[])[];
}

/** A column whose every row is empty adds nothing. It goes, header and all. */
export function withoutEmptyColumns({ header, numeric, rows }: Table) {
	const kept = header.reduce<number[]>((filled, _, column) => {
		if (
			rows.some(row => {
				switch (row[column]?.text ?? '') {
					case '':
					case '-':
						return false;
					default:
						return true;
				}
			})
		) {
			filled.push(column);
		}
		return filled;
	}, []);
	return {
		header: kept.map(column => header[column] ?? ''),
		numeric: kept.map(column => numeric[column] ?? false),
		rows: rows.map(row => kept.map(column => row[column] ?? { text: '' })),
	} satisfies Table;
}

/**
 * The lines of each table. The first `leading` columns are as wide as the widest of all tables so
 * that those columns line up across them. The widths count the text before it is painted.
 */
export function renderAligned(tables: readonly Table[], leading: number, paint: Paint) {
	const own = tables.map(table => widthsOf(table));
	const shared = Array.from(
		{ length: leading },
		(_, column) => max(own, widths => widths[column]) ?? 0,
	);
	return tables.map(({ header, numeric, rows }, index) => {
		const widths = (own[index] ?? []).map((width, column) => shared[column] ?? width);
		const heading = header.map(text => ({ text, format: 'dim' }) satisfies Cell);
		return [heading, ...rows].map(row =>
			row
				.map((cell, column) =>
					padCell(cell, widths[column] ?? 0, numeric[column] === true, paint),
				)
				.join(GAP)
				.trimEnd(),
		);
	});
}

function widthsOf({ header, rows }: Table) {
	return header.map(({ length }, column) =>
		Math.max(length, max(rows, row => row[column]?.text.length) ?? 0),
	);
}

/** The padding stays outside the style, so that `trimEnd` removes it from the end of a line. */
export function padCell({ text, format }: Cell, width: number, numeric: boolean, paint: Paint) {
	const padding = ' '.repeat(Math.max(0, width - text.length));
	const styled = typeof format === 'undefined' ? text : paint(format, text);
	return numeric ? `${padding}${styled}` : `${styled}${padding}`;
}
