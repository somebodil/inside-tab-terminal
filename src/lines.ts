// The text of a terminal, and the cells that it is in: a character of Korean
// takes two, and an emoji of several characters may take one.
import type { IBuffer, IBufferLine } from '@xterm/xterm';
import type { Line } from './find';

function textOf(line: IBufferLine, next: IBufferLine | undefined): string {
	if (!next?.isWrapped) return line.translateToString(true);
	const text = line.translateToString();
	// A wide character that found one cell only at the end of the row left it empty.
	return line.getCell(line.length - 1)?.getCode() === 0 && next.getCell(0)?.getWidth() === 2 ? text.slice(0, -1) : text;
}

/** The line that goes over a row, with no more rows than `most` before and after that one. */
export function lineAround(buffer: IBuffer, row: number, most: number): Line {
	let first = row;
	while (row - first < most && first > 0 && buffer.getLine(first)?.isWrapped) first--;
	return lineFrom(buffer, first, row + most);
}

function lineFrom(buffer: IBuffer, row: number, last = Infinity): Line {
	const texts: string[] = [];
	for (let line = buffer.getLine(row); line;) {
		const next = buffer.getLine(row + texts.length + 1);
		texts.push(textOf(line, next));
		line = next?.isWrapped && row + texts.length <= last ? next : undefined;
	}
	return { row, texts };
}

/** All lines, from the oldest. */
export function* linesOf(buffer: IBuffer): Generator<Line> {
	for (let row = 0; row < buffer.length;) {
		const line = lineFrom(buffer, row);
		yield line;
		row += line.texts.length;
	}
}

/** The cells of the character at a place in the text of a row: the first one, and the one after it. */
export function cellsAt(line: IBufferLine, place: number): [number, number] {
	for (let x = 0, at = 0; x < line.length; x++) {
		const cell = line.getCell(x)!;
		// The second cell of a wide one.
		if (cell.getWidth() === 0) continue;
		at += cell.getChars().length || 1;
		if (at > place) return [x, x + cell.getWidth()];
	}
	return [line.length, line.length];
}
