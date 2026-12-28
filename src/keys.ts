// Keys as the settings hold them: `Ctrl+Shift+T, F12`. Nothing here knows
// Obsidian, so the tests run with Node.js alone.

/** What a key event says, as far as it is needed here. */
export type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

const MODIFIERS: Record<string, string> = {
	ctrl: 'ctrl', control: 'ctrl', alt: 'alt', option: 'alt', shift: 'shift', cmd: 'cmd', command: 'cmd', meta: 'cmd', win: 'cmd',
};

// With Shift they type { and }.
const BRACKETS: Record<string, string> = { BracketLeft: '[', BracketRight: ']' };

/** Whether a key press is one of the keys of a list. */
export function isOneOf(press: KeyPress, keys: string): boolean {
	const held = [press.ctrlKey && 'ctrl', press.altKey && 'alt', press.shiftKey && 'shift', press.metaKey && 'cmd'].filter(Boolean).sort().join();
	// A letter by its key on the keyboard: with Korean input, T types ㅅ.
	const pressed = (/^(?:Key|Digit)(.)$/.exec(press.code)?.[1] ?? BRACKETS[press.code] ?? press.key).toLowerCase();
	return keys.split(',').some((key) => {
		const parts = key.trim().toLowerCase().split('+');
		const base = parts.pop();
		return base === pressed && parts.map((part) => MODIFIERS[part.trim()] ?? part).sort().join() === held;
	});
}
