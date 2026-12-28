// Keys as the settings hold them: `Ctrl+Shift+T, F12`. Nothing here knows
// Obsidian, so the tests run with Node.js alone.

/** What a key event says, as far as it is needed here. */
export type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

const MODIFIERS: Record<string, string> = {
	ctrl: 'ctrl', control: 'ctrl', alt: 'alt', option: 'alt', shift: 'shift', cmd: 'cmd', command: 'cmd', meta: 'cmd', win: 'cmd',
};

// With Shift they type {, } and ".
const SIGNS: Record<string, string> = { BracketLeft: '[', BracketRight: ']', Quote: '\'' };

// As they are printed on the keys, or typed with Shift.
const NAMES: Record<string, string> = { up: 'arrowup', down: 'arrowdown', left: 'arrowleft', right: 'arrowright', '"': '\'' };

/** Keys that Obsidian has for a command, as far as it is needed here. */
export interface HotkeyLike {
	readonly modifiers: readonly string[];
	readonly key: string;
	// Set by some versions in place of the key.
	readonly code?: string;
}

const heldIn = (press: KeyPress): string =>
	[press.ctrlKey && 'ctrl', press.altKey && 'alt', press.shiftKey && 'shift', press.metaKey && 'cmd'].filter(Boolean).sort().join();

/** Whether a key press is one of the keys that Obsidian has for a command, which it compares in this way itself. `named` is the key as Obsidian names it, whatever it types. */
export function isHotkey(press: KeyPress, named: string, hotkeys: readonly HotkeyLike[], mac: boolean): boolean {
	const held = heldIn(press);
	return hotkeys.some(({ modifiers, key, code }) => {
		const wanted = modifiers.map((modifier) => modifier === 'Mod' ? (mac ? 'cmd' : 'ctrl') : MODIFIERS[modifier.toLowerCase()]);
		const base = code?.replace(/^Key/, '') ?? key;
		return [...new Set(wanted)].sort().join() === held && (base === named || base.toLowerCase() === press.key.toLowerCase());
	});
}

/** Whether a key press is one of the keys of a list. */
export function isOneOf(press: KeyPress, keys: string): boolean {
	const held = heldIn(press);
	// A letter by its key on the keyboard: with Korean input, T types ㅅ.
	const pressed = (/^(?:Key|Digit)(.)$/.exec(press.code)?.[1] ?? SIGNS[press.code] ?? press.key).toLowerCase();
	return keys.split(',').some((key) => {
		const parts = key.trim().toLowerCase().split('+');
		const base = parts.pop()!;
		return (NAMES[base] ?? base) === pressed && parts.map((part) => MODIFIERS[part.trim()] ?? part).sort().join() === held;
	});
}
