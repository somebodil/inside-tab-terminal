// Which fonts a terminal can use, and the letters of Korean that it brings along.

/** What xterm.js is told of the font. */
export interface Font {
	readonly fontSize: number;
	readonly fontFamily: string;
	readonly lineHeight: number;
}

// Of these every system has one.
const FIXED_WIDTH = 'ui-monospace, SFMono-Regular, Menlo, "Cascadia Mono", Consolas, "DejaVu Sans Mono", monospace';

/**
 * The fonts of a list that a terminal can use, and those of the system after
 * them. A terminal has a cell of one width for every character, so a font for
 * reading would stand in it with gaps. An emoji font has wide digits.
 */
function fixedWidthOf(families: string): string {
	const context = pen();
	const all = `${families}, ${FIXED_WIDTH}`.match(/"[^"]*"|'[^']*'|[^\s,"'][^,]*/g)!;
	return all.filter((family) => {
		context.font = `16px ${family}, monospace`;
		const [first, ...others] = ['i', 'W', '0', '.'].map((char) => context.measureText(char).width);
		return others.every((width) => Math.abs(width - first) < 0.01);
	}).join(', ');
}

/**
 * How high a row is, in pixels and by the height of the letters: a quarter more
 * to read well, but no more than the lines that make up a box fill, or they are
 * broken at every row. Many fonts leave no room at all.
 */
function rowOf(families: string, size: number): { row: number; lineHeight: number } {
	const context = pen();
	// At this size nothing is rounded.
	context.font = `100px ${families}`;
	const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = context.measureText('W');
	const { actualBoundingBoxAscent: over, actualBoundingBoxDescent: under } = context.measureText('│');
	const pixels = size / 100, letters = Math.round(up * pixels) + Math.round(down * pixels);
	// The room is the same above and below the letters. In whole pixels: with a part of one, every other row stands a little off.
	const row = letters + Math.max(0, Math.floor(Math.min(letters / 4, 2 * Math.min(over - up, under - down) * pixels)));
	// A little over, as the terminal cuts off what is below a whole one.
	return { row, lineHeight: (row + 0.01) / letters };
}

// What goes lowest and highest in a line of text.
const FAR = [...'_gjpqy,;|()[]{}QÅÊ'];
// How far they are lifted at most, in dots of the screen: a font that goes lower does so in every terminal.
const MOST = 4;

/** Each of these letters as parts of its ink, by how far down from its base they are, in dots. */
function inkOf(families: string, size: number): Map<number, number>[] {
	const context = pen(), { canvas } = context, room = Math.ceil(1.5 * size);
	canvas.width = room * FAR.length;
	canvas.height = 2 * room;
	context.font = `${size}px ${families}`;
	FAR.forEach((letter, i) => { context.fillText(letter, (i + 0.25) * room, room); });
	const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
	return FAR.map((_, i) => {
		const rows = new Map<number, number>();
		let all = 0;
		for (let y = 0; y < canvas.height; y++) {
			let ink = 0;
			for (let x = i * room; x < (i + 1) * room; x++) ink += data[4 * (y * canvas.width + x) + 3];
			if (ink > 0) rows.set(y - room, ink);
			all += ink;
		}
		for (const [y, ink] of rows) rows.set(y, ink / all);
		return rows;
	});
}

/**
 * How far the letters have to stand higher in a row than they would, in pixels
 * of the page: a row has whole dots of the screen, and the strokes that go
 * lowest, such as the whole of `_`, may come to lie below them. Where not all
 * have room, the letter that loses most loses the least. `row` is its height,
 * and `el` an element of the page that is seen.
 */
export function liftOf(el: HTMLElement, { fontFamily, fontSize }: Font, row: number): number {
	const ratio = el.win.devicePixelRatio, height = row * ratio, letters = inkOf(fontFamily, fontSize * ratio);
	// A row that is no whole number of dots may end a dot earlier.
	const end = height - (Math.abs(height - Math.round(height)) < 0.02 ? 0 : 1);
	// Only the page knows how it rounds: a line as those of the terminal, with something of no size on its base.
	const line = el.createDiv({ cls: 'inside-tab-terminal-line', text: 'W' }), base = line.createSpan();
	let best = 0, least = Infinity;
	for (let lift = 0; lift <= MOST; lift++) {
		line.setCssProps({ 'font-family': fontFamily, 'font-size': `${fontSize}px`, 'line-height': `${row - 2 * lift / ratio}px` });
		const down = (base.getBoundingClientRect().bottom - line.getBoundingClientRect().top) * ratio;
		const lost = Math.max(...letters.map((rows) => {
			let lost = 0;
			for (const [y, ink] of rows) if (down + y < -0.05 || down + y + 1 > end + 0.05) lost += ink;
			return lost;
		}));
		// A tip that is hardly seen is no reason.
		if (lost < least - 0.05) [best, least] = [lift, lost];
	}
	line.remove();
	return best / ratio;
}

// The letters of Korean that the plugin has with it (font/hangul.py), and what they are called on a page, before their
// size in percent.
const HANGUL = 'inside-tab-terminal-hangul-';
// Also the parts of a syllable: the names of files on a Mac are written with them.
const HANGUL_RANGE = 'U+1100-11FF, U+3131-318F, U+AC00-D7A3';
// From the lowest dot of them to the highest one, by their size. Each is as wide as its size.
const HANGUL_HEIGHT = 0.95;
// How much of a row they may take: with more, the rows run into each other.
const OF_ROW = 7 / 8;

/**
 * How large the letters of Korean have to be, in percent, or null when those of
 * the fonts fill the two cells that they have. Few fonts for a terminal have
 * any, and those that the system lends stand apart.
 */
function hangulSizeOf(families: string, size: number, row: number): number | null {
	const context = pen();
	context.font = `100px ${families}`;
	const cells = 2 * context.measureText('W').width / 100, own = context.measureText('한').width / 100;
	if (Math.abs(own / cells - 1) < 0.05) return null;
	return Math.round(100 * Math.min(cells, OF_ROW * row / size / HANGUL_HEIGHT));
}

/** The name of the letters of Korean in a size, once the page has them. */
async function hangulIn(page: Document, percent: number): Promise<string> {
	const name = HANGUL + percent;
	const there = () => [...page.fonts].some(({ family }) => family === name);
	if (!there()) {
		const { default: url } = await import('../font/hangul.woff2');
		// Chromium has sizeAdjust, and TypeScript does not know of it.
		const looks: FontFaceDescriptors & { sizeAdjust: string } = { unicodeRange: HANGUL_RANGE, sizeAdjust: `${percent}%` };
		const face = await new FontFace(name, `url(${url})`, looks).load();
		// Another terminal may have been faster.
		if (!there()) page.fonts.add(face);
	}
	return name;
}

/** Takes the letters of Korean out of a page again. */
export function dropHangul(page: Document): void {
	for (const face of [...page.fonts]) if (face.family.startsWith(HANGUL)) page.fonts.delete(face);
}

/** The font of a terminal on a page, out of the fonts that are wanted. */
export async function fontOf(page: Document, wanted: string, fontSize: number): Promise<Font> {
	const families = fixedWidthOf(wanted);
	const { row, lineHeight } = rowOf(families, fontSize);
	const percent = hangulSizeOf(families, fontSize, row);
	// Without them a terminal still works.
	const hangul = percent !== null && await hangulIn(page, percent).catch(() => null);
	// First, or the system lends its own; they have no other letters.
	return { fontSize, fontFamily: hangul ? `${hangul}, ${families}` : families, lineHeight };
}

function pen(): CanvasRenderingContext2D {
	return createEl('canvas').getContext('2d')!;
}
