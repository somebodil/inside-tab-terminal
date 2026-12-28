// Words in the lines of a terminal, by their text alone. Nothing here knows
// Obsidian or xterm.js, so the tests run with Node.js alone.

/** A line as a program wrote it: the rows that it takes, and the first of them. */
export interface Line {
	readonly row: number;
	readonly texts: string[];
}

/** Where words were found: the row and the place in its text of the first character, and of the last. */
export interface Found {
	readonly row: number;
	readonly from: number;
	readonly endRow: number;
	readonly to: number;
}

const plain = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** Words as they are, small or capital. A Mac has file names with the letters of Korean, or an accent, taken apart: both are found. */
function patternOf(words: string): RegExp {
	return new RegExp([...new Set([words, words.normalize('NFC'), words.normalize('NFD')])].map(plain).join('|'), 'giu');
}

/** All places of the words, from the first to the last, also where a line goes on in the next row. */
export function findIn(lines: Iterable<Line>, words: string): Found[] {
	const found: Found[] = [];
	if (!words) return found;
	const pattern = patternOf(words);
	for (const { row, texts } of lines) {
		// The row that a place is in, and where the text of that row starts: both only go on.
		let at = 0, start = 0;
		const place = (index: number): [number, number] => {
			while (index >= start + texts[at].length) start += texts[at++].length;
			return [row + at, index - start];
		};
		for (const { index, 0: { length } } of texts.join('').matchAll(pattern)) {
			const [first, from] = place(index), [endRow, to] = place(index + length - 1);
			found.push({ row: first, from, endRow, to });
		}
	}
	return found;
}

/** The last of the found places that starts at a place or before it; -1 when all come after it. */
export function lastUpTo(found: readonly Found[], row: number, from: number): number {
	let low = 0, high = found.length;
	while (low < high) {
		const middle = (low + high) >> 1, place = found[middle];
		if (place.row < row || (place.row === row && place.from <= from)) low = middle + 1;
		else high = middle;
	}
	return low - 1;
}
