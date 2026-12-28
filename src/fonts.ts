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
