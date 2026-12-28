// The colors of the theme of Obsidian, as the terminal takes them: worked out,
// as #rrggbbaa. Obsidian writes some in ways that xterm.js does not read, and
// takes colors of its own for.
import type { ITheme } from '@xterm/xterm';
import type { Marks } from './finder';

// The colors of a terminal, plain and bright, by those of Obsidian.
const COLORS = [
	['red', 'brightRed', '--color-red'],
	['green', 'brightGreen', '--color-green'],
	['yellow', 'brightYellow', '--color-yellow'],
	['blue', 'brightBlue', '--color-blue'],
	['magenta', 'brightMagenta', '--color-purple'],
	['cyan', 'brightCyan', '--color-cyan'],
] as const;

/** Hands `use` a way to get the color of a variable, or of the last one painted over the others. */
function withColors<T>(use: (color: (...variables: string[]) => string) => T): T {
	const context = createEl('canvas', { attr: { width: 1, height: 1 } }).getContext('2d', { willReadFrequently: true })!;
	// In the page itself: a hidden terminal is not in it, and has no colors.
	const probe = activeDocument.body.createSpan();
	const used = use((...variables) => {
		context.clearRect(0, 0, 1, 1);
		for (const variable of variables) {
			probe.setCssStyles({ color: `var(${variable})` });
			context.fillStyle = getComputedStyle(probe).color;
			context.fillRect(0, 0, 1, 1);
		}
		return `#${[...context.getImageData(0, 0, 1, 1).data].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
	});
	probe.remove();
	return used;
}

export function themeOf(): ITheme {
	return withColors((color) => {
		const background = color('--background-primary'), foreground = color('--text-normal');
		const dark = activeDocument.body.hasClass('theme-dark');
		const theme: ITheme = {
			background,
			foreground,
			cursor: color('--interactive-accent'),
			cursorAccent: background,
			selectionBackground: color('--text-selection'),
			scrollbarSliderBackground: color('--background-modifier-border-hover'),
			scrollbarSliderHoverBackground: color('--background-modifier-border-focus'),
			scrollbarSliderActiveBackground: color('--background-modifier-border-focus'),
			// Black and white are the ends of the theme: what is meant to be seen
			// on the background is, in a light theme as in a dark one.
			black: dark ? color('--color-base-40') : foreground,
			brightBlack: color('--text-faint'),
			white: dark ? foreground : color('--text-muted'),
			brightWhite: foreground,
		};
		for (const [plain, bright, variable] of COLORS) theme[plain] = theme[bright] = color(variable);
		return theme;
	});
}

/** The colors for what is found, as #rrggbb: nothing shines through them. */
export function marksOf(): Marks {
	return withColors((color) => {
		const over = (variable: string) => color('--background-primary', variable).slice(0, 7);
		// Obsidian 1.16 has the second one, and takes the first one from themes that have it.
		return { found: over('--text-highlight-bg, var(--highlight-background-yellow)'), current: over('--interactive-accent') };
	});
}
