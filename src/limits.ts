// Limits for the numbers in what a program prints. xterm.js does as often as it
// is told what one of these codes asks for, and a file that is shown by mistake
// may ask for a billion lines: all of Obsidian would wait for them.
import type { Terminal } from '@xterm/xterm';

/** The codes that are done number by number, by their last letter, and how often makes a difference on a screen. */
const MOST: Record<string, (screen: { cols: number; rows: number }) => number> = {
	// Lines in and out, and the screen up and down.
	L: ({ rows }) => rows,
	M: ({ rows }) => rows,
	S: ({ rows }) => rows,
	T: ({ rows }) => rows,
	// To the next tab stop, and to the one before.
	I: ({ cols }) => cols,
	Z: ({ cols }) => cols,
	// The last letter once more.
	b: ({ cols, rows }) => cols * rows,
};

interface Core {
	registerCsiHandler(id: { final: string }, takes: (numbers: { params: Int32Array }) => boolean): void;
}

/** Has the terminal do no more than its screen can show. */
export function limitNumbers(terminal: Terminal): void {
	// The API gives a copy of the numbers; here they can be changed before xterm.js takes them.
	const { _core: core } = terminal as unknown as { _core: Core };
	for (const [final, most] of Object.entries(MOST)) {
		core.registerCsiHandler({ final }, ({ params }) => {
			params[0] = Math.min(params[0], most(terminal));
			return false;
		});
	}
}
