// Which fonts a terminal can use.

// Of these every system has one.
const FIXED_WIDTH = 'ui-monospace, SFMono-Regular, Menlo, "Cascadia Mono", Consolas, "DejaVu Sans Mono", monospace';

/**
 * The fonts of a list that a terminal can use, and those of the system after
 * them. A terminal has a cell of one width for every character, so a font for
 * reading would stand in it with gaps. An emoji font has wide digits.
 */
export function fixedWidthOf(families: string): string {
	const context = createEl('canvas').getContext('2d')!;
	const all = `${families}, ${FIXED_WIDTH}`.match(/"[^"]*"|'[^']*'|[^\s,"'][^,]*/g)!;
	return all.filter((family) => {
		context.font = `16px ${family}, monospace`;
		const [first, ...others] = ['i', 'W', '0', '.'].map((char) => context.measureText(char).width);
		return others.every((width) => Math.abs(width - first) < 0.01);
	}).join(', ');
}

/**
 * How high a row is, by the height of the letters: a quarter more to read well,
 * but no more than the lines that make up a box fill, or they are broken at
 * every row. Many fonts leave no room at all.
 */
export function lineHeightOf(families: string, size: number): number {
	const context = createEl('canvas').getContext('2d')!;
	// At this size nothing is rounded.
	context.font = `100px ${families}`;
	const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = context.measureText('W');
	const { actualBoundingBoxAscent: over, actualBoundingBoxDescent: under } = context.measureText('│');
	const pixels = size / 100, letters = Math.round(up * pixels) + Math.round(down * pixels);
	// The room is the same above and below the letters. In whole pixels: with a part of one, every other row stands a little off.
	const room = Math.floor(Math.min(letters / 4, 2 * Math.min(over - up, under - down) * pixels));
	// A little over, as the terminal cuts off what is below a whole one.
	return (letters + Math.max(0, room) + 0.01) / letters;
}
