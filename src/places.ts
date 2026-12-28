// The places in files that programs print, by the text alone. Nothing here
// knows Obsidian, so the tests run with Node.js alone.

/** A place in a file that a program printed: `src/a.ts:12:5`, `File "a.py", line 3`, `a.ts(12,5)`. Lines and columns from 1, as printed. */
export interface PrintedPlace {
	from: number;
	to: number;
	path: string;
	line: number;
	column: number;
}

const PRINTED = [
	/File "([^"]+)", line (\d+)/g,
	// From the start of a word only, and up to a letter that ends a name: a long text without a space is read once.
	/(?<![\p{L}\p{N}_@.+\-~\\/])((?:[A-Za-z]:[\\/])?[\p{L}\p{N}_@.+\-~\\/]+(?<=[\p{L}\p{N}_-]\.?[\p{L}\p{N}_]))(?::(\d+)(?::(\d+))?|\((\d+),(\d+)\))/gu,
];

export function placesIn(printed: string): PrintedPlace[] {
	const found: PrintedPlace[] = [];
	for (const pattern of PRINTED) {
		for (const match of printed.matchAll(pattern)) {
			const from = match.index, to = from + match[0].length;
			if (found.some((other) => from < other.to && other.from < to)) continue;
			found.push({ from, to, path: match[1], line: Number(match[2] ?? match[4]), column: Number(match[3] ?? match[5] ?? 1) });
		}
	}
	return found;
}
