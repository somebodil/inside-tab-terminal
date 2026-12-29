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
	// The letters as they come out in their own size, as xterm.js measures them. What 100 pixels would give is off by one at times.
	context.font = `${size}px ${families}`;
	const own = context.measureText('W'), letters = own.fontBoundingBoxAscent + own.fontBoundingBoxDescent, pixels = size / 100;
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
	line.style.fontFamily = fontFamily;
	line.style.fontSize = `${fontSize}px`;
	let best = 0, least = Infinity;
	for (let lift = 0; lift <= MOST; lift++) {
		line.style.lineHeight = `${row - 2 * lift / ratio}px`;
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

// The letters that have two cells, as the plugin brings them into a page: from one of these fonts, for signs that the
// fonts of the terminal have in another width.
interface Wide {
	readonly name: string;
	readonly range: string;
	/** Some of them, to see how wide they are without this. */
	readonly signs: readonly string[];
	/** How wide each is, and how high they are from the lowest dot to the highest one, by their size; else it is looked up in the font. */
	readonly box?: Box;
	readonly source: () => Promise<string>;
}

interface Box {
	readonly width: number;
	readonly height: number;
}

// What they are called on a page, before their name and their size in percent.
const WIDE = 'inside-tab-terminal-';

// The letters of Korean are in the plugin (font/hangul.py), also the parts of a syllable: the names of files on a Mac are
// written with them.
const HANGUL: Wide = {
	name: 'hangul',
	range: 'U+1100-11FF, U+3131-318F, U+AC00-D7A3',
	signs: ['한'],
	box: { width: 1, height: 0.95 },
	source: async () => `url(${(await import('../font/hangul.woff2')).default})`,
};

// Those of Chinese and Japanese, and signs as wide as they are, are in fonts that the systems have: Mac, Windows, Linux.
const HAN = (name: string, ...fonts: string[]): Wide => ({
	name,
	range: 'U+2E80-303E, U+3041-3130, U+3190-A4CF, U+F900-FAFF, U+FE30-FE6F, U+FF01-FF60, U+FFE0-FFE6, U+20000-3FFFD',
	signs: ['漢', 'あ', '「'],
	box: { width: 1, height: 0.95 },
	source: () => Promise.resolve(fonts.map((font) => `local("${font}")`).join(', ')),
});
const JAPANESE = HAN('japanese', 'HiraginoSans-W3', 'HiraKakuProN-W3', 'YuGothic-Regular', 'Yu Gothic Regular', 'Meiryo', 'MS Gothic', 'NotoSansCJKjp-Regular', 'Noto Sans CJK JP', 'NotoSansCJKkr-Regular', 'Noto Sans CJK KR', 'IPAGothic');
const CHINESE = HAN('chinese', 'PingFangSC-Regular', 'STHeitiSC-Light', 'MicrosoftYaHei', 'Microsoft YaHei', 'NotoSansCJKsc-Regular', 'Noto Sans CJK SC', 'WenQuanYi Zen Hei', 'WenQuanYi Micro Hei');
const TRADITIONAL = HAN('traditional', 'PingFangTC-Regular', 'STHeitiTC-Light', 'MicrosoftJhengHeiRegular', 'Microsoft JhengHei', 'NotoSansCJKtc-Regular', 'Noto Sans CJK TC');

// Emoji, with what joins several into one, and the digits that some are made of.
const EMOJI: Wide = {
	name: 'emoji',
	range: `U+23, U+2A, U+30-39, U+200D, U+20E3, U+FE0F, U+E0020-E007F, ${rangeOf(/\p{Emoji}/u, 0x203C, 0x1FBFF)}`,
	signs: ['😀', '⚠️', '❤️'],
	source: () => Promise.resolve('local("AppleColorEmoji"), local("Apple Color Emoji"), local("SegoeUIEmoji"), local("Segoe UI Emoji"), local("NotoColorEmoji"), local("Noto Color Emoji")'),
};

/** The signs from one to another that are of a kind, as the page wants them. */
function rangeOf(kind: RegExp, from: number, to: number): string {
	const parts: string[] = [];
	for (let code = from; code <= to; code++) {
		const start = code;
		while (code <= to && kind.test(String.fromCodePoint(code))) code++;
		if (code > start) parts.push(`U+${start.toString(16)}-${(code - 1).toString(16)}`);
	}
	return parts.join(', ');
}

/** All of them but the emoji, in the order in which they are asked for a sign: many are written in another way in each language. */
function wideOnes(): Wide[] {
	const { language } = navigator;
	if (/^zh.*(hant|tw|hk|mo)/i.test(language)) return [HANGUL, TRADITIONAL, CHINESE, JAPANESE];
	return /^zh/i.test(language) ? [HANGUL, CHINESE, JAPANESE] : [HANGUL, JAPANESE, CHINESE];
}

// How much of a row they may take: with more, the rows run into each other. Where that leaves more than this part of the
// two cells empty, the letters of a word stand apart, and one free dot between two rows has to do. In a font whose rows are
// low for its wide cells even that leaves too much, and the highest letters may come to touch.
const OF_ROW = 7 / 8, EMPTY = 1 / 10, TOO_EMPTY = 0.12;

/** How large letters of two cells have to be to fill them, in percent. */
function wideSizeOf({ width, height }: Box, cells: number, size: number, row: number): number {
	const wide = cells / width, high = (pixels: number) => pixels / size / height;
	return Math.floor(100 * Math.min(wide, Math.max(high(OF_ROW * row), Math.min((1 - EMPTY) * wide, high(row - 1)), Math.min((1 - TOO_EMPTY) * wide, high(row)))));
}

/** How wide and high a sign is in a font. */
async function boxOf(sign: string, source: string): Promise<Box> {
	const face = await new FontFace(`${WIDE}measured`, source).load(), context = pen(), { canvas } = context;
	activeDocument.fonts.add(face);
	canvas.width = canvas.height = 300;
	context.font = `100px ${WIDE}measured`;
	context.fillText(sign, 50, 200);
	const { width } = context.measureText(sign), { data } = context.getImageData(0, 0, 300, 300);
	activeDocument.fonts.delete(face);
	const inked = Array.from({ length: 300 }, (_, y) => data.subarray(1200 * y, 1200 * (y + 1)).some((part, i) => i % 4 === 3 && part > 0));
	return { width: width / 100, height: (inked.lastIndexOf(true) + 1 - inked.indexOf(true)) / 100 };
}

/** How wide a sign is, by the size of the font. */
function widthOf(sign: string, families: string): number {
	const context = pen();
	context.font = `100px ${families}`;
	return context.measureText(sign).width / 100;
}

/** The name of wide letters in the size for these cells and rows, once the page has them; null when the system has none of their fonts. */
async function wideIn(page: Document, letters: Wide, cells: number, size: number, row: number): Promise<string | null> {
	try {
		const source = await letters.source(), box = letters.box ?? await (boxes[letters.name] ??= boxOf(letters.signs[0], source));
		const percent = wideSizeOf(box, cells, size, row), family = `${WIDE}${letters.name}-${percent}`;
		const there = () => [...page.fonts].some((face) => face.family === family);
		if (there()) return family;
		// Chromium has sizeAdjust, and TypeScript does not know of it.
		const looks: FontFaceDescriptors & { sizeAdjust: string } = { unicodeRange: letters.range, sizeAdjust: `${percent}%` };
		const face = await new FontFace(family, source, looks).load();
		// Another terminal may have been faster.
		if (!there()) page.fonts.add(face);
		return family;
	} catch {
		// Without them a terminal still works.
		return null;
	}
}

// What was looked up in the fonts of the system.
const boxes: Record<string, Promise<Box>> = {};

/** Takes the wide letters out of a page again. */
export function dropWide(page: Document): void {
	for (const face of [...page.fonts]) if (face.family.startsWith(WIDE)) page.fonts.delete(face);
}

/** The font of a terminal on a page, out of the fonts that are wanted. */
export async function fontOf(page: Document, wanted: string, fontSize: number): Promise<Font> {
	const families = fixedWidthOf(wanted);
	const { row, lineHeight } = rowOf(families, fontSize);
	const cells = 2 * widthOf('W', families);
	// Few fonts for a terminal have any, and those that the system lends stand apart. One that has them in the right width keeps them.
	const missing = [...wideOnes(), EMOJI].filter(({ signs }) => signs.some((sign) => {
		const part = widthOf(sign, families) / cells;
		return part < 0.95 || part > 1.01;
	}));
	const wide = await Promise.all(missing.map((letters) => wideIn(page, letters, cells, fontSize, row)));
	const known = missing.flatMap(({ name }, i) => wide[i] === null ? [] : [{ name: wide[i], last: name === EMOJI.name && !CSS.supports('font-variant-emoji', 'unicode') }]);
	const [first, last] = [false, true].map((which) => known.filter((one) => one.last === which).map(({ name }) => name));
	// First, or the system lends its own. The emoji have digits and signs of one cell as well: where the page cannot be
	// told to take those from other fonts (styles.css) they are last, and a font that has a heart draws a small one.
	return { fontSize, fontFamily: [...first, families, ...last].join(', '), lineHeight };
}

/** The fonts of a terminal for what is no emoji: a canvas would take the one for emoji for every sign that it has. */
export function withoutEmoji(families: string): string {
	return families.split(', ').filter((family) => !family.includes(`${WIDE}${EMOJI.name}-`)).join(', ');
}

export function pen(): CanvasRenderingContext2D {
	return createEl('canvas').getContext('2d')!;
}
