import type { InspectColor } from 'node:util';

import { max } from 'd3-array';

type Color = InspectColor | `#${string}`;
type Format = Color | readonly Color[];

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

/** The widest values of the leading columns across the tables. */
export function alignedWidths(leading: number, tables: Iterable<readonly number[]>) {
	const widths = Array.from({ length: leading }, () => 0);
	for (const table of tables) {
		for (const [column, width] of table.entries()) {
			if (column === leading) break;

			const current = widths[column];
			if (typeof current !== 'undefined' && width > current) widths[column] = width;
		}
	}
	return widths;
}

/** Measure the text before it is painted. Render the same table with optional shared widths. */
export function prepareTable(table: Table) {
	const { header, numeric, rows } = withoutEmptyColumns(table);
	const widths = header.map(({ length }, column) =>
		Math.max(length, max(rows, row => row[column]?.text.length) ?? 0),
	);
	const heading = header.map(text => ({ text, format: 'dim' }) satisfies Cell);
	return { header, widths, render };

	function render(paint: Paint, shared: readonly number[] = []) {
		return [heading, ...rows].map(row =>
			row
				.map((cell, column) =>
					padCell(
						cell,
						shared[column] ?? widths[column] ?? 0,
						numeric[column] === true,
						paint,
					),
				)
				.join(GAP)
				.trimEnd(),
		);
	}
}

/** A column whose every row is empty adds nothing. It goes, header and all. */
function withoutEmptyColumns({ header, numeric, rows }: Table) {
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

/** The padding stays outside the style, so that `trimEnd` removes it from the end of a line. */
export function padCell({ text, format }: Cell, width: number, numeric: boolean, paint: Paint) {
	const padding = ' '.repeat(Math.max(0, width - text.length));
	const styled = typeof format === 'undefined' ? text : paint(format, text);
	return numeric ? `${padding}${styled}` : `${styled}${padding}`;
}
