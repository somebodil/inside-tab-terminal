// Signs of one cell that a font draws wider than that, such as ✔ and ❤ out of the fonts of Windows.

import { withoutEmoji } from './fonts';

// Punctuation, numbers in circles, arrows, stars and the like. Letters may go over their cells a little, and lines and
// blocks (U+2500-259F), as the signs of the fonts for prompts, are made to touch what stands beside them.
const SIGN = /[\u2010-\u24ff\u25a0-\u2e7f]/, ONLY_SIGNS = /^[\u2010-\u24ff\u25a0-\u2e7f]+$/, EMOJI = /\p{Emoji_Presentation}/u;

/** How many are kept in mind. */
const MOST = 2000;

/** How large a sign has to be for its cell, by the size of the font, and what is then between two of them in pixels. */
interface Fit {
	readonly size: number;
	readonly between: number;
}

/**
 * Keeps such signs off what stands right behind them, however often xterm.js
 * draws the rows: there they get smaller. With nothing behind them they are as
 * large as their font has them. The option of xterm.js for this is not for
 * rows that are elements of the page. `now` tells how wide a cell is, and names
 * the font of the terminal.
 */
export function keepApart(rows: HTMLElement, now: () => { cell: number; font: string }): void {
	// Each is measured once: to ask the page for every sign of a full screen takes many times as long as to draw it.
	const fits = new Map<string, Fit | null>();
	new MutationObserver((changes) => {
		const { cell, font } = now();
		for (const row of new Set(changes.map(({ target }) => target as HTMLElement))) {
			if (!SIGN.test(row.textContent)) continue;
			// xterm.js pulls together what is wider than its cells.
			for (const span of row.querySelectorAll<HTMLElement>('span[style*="letter-spacing: -"]')) {
				const text = span.textContent;
				if (!ONLY_SIGNS.test(text) || EMOJI.test(text) || (text.length === 1 && isFree(span.nextElementSibling as HTMLElement | null))) continue;
				const key = [text, span.hasClass('xterm-bold'), span.hasClass('xterm-italic'), span.style.letterSpacing, cell, font].join();
				let fit = fits.get(key);
				if (fit === undefined) {
					// Hidden, it has no size; xterm.js draws it again when it is seen.
					if (!span.isShown()) continue;
					// Graphs out of dots are another text each time.
					if (fits.size === MOST) fits.clear();
					fits.set(key, fit = fitOf(span, text, cell));
				}
				if (fit) take(span, fit);
			}
		}
	}).observe(rows, { childList: true, subtree: true });
}

function take(span: HTMLElement, { size, between }: Fit): void {
	span.setCssProps({ 'font-size': `${size}em`, 'letter-spacing': `${between}px` });
}

/** How signs that go over their cells fit into them; null when they do already. */
function fitOf(span: HTMLElement, text: string, cell: number): Fit | null {
	const { fontStyle, fontWeight, fontSize, fontFamily } = span.win.getComputedStyle(span), context = createEl('canvas').getContext('2d')!;
	context.font = `${fontStyle} ${fontWeight} ${fontSize} ${withoutEmoji(fontFamily)}`;
	// The ink of some goes on where they end.
	const wide = Math.max(cell - parseFloat(span.style.letterSpacing), ...[...text].map((sign) => context.measureText(sign).actualBoundingBoxRight));
	// A little is only the room that a font leaves beside its signs.
	if (wide < 1.05 * cell) return null;
	const size = cell / wide;
	take(span, { size, between: 0 });
	return { size, between: cell - span.getBoundingClientRect().width / text.length };
}

/** Whether what comes next leaves its first cell empty; a color of its own would cover the sign. */
function isFree(next: HTMLElement | null): boolean {
	return !next || (/^\s/.test(next.textContent) && !next.style.backgroundColor && !/xterm-(bg|cursor-block)/.test(next.className));
}
