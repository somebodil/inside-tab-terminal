// Key presses, and the keys that Obsidian has for a command. Nothing here knows
// Obsidian, so the tests run with Node.js alone.

/** What a key event says, as far as it is needed here. */
export type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

/** Keys that Obsidian has for a command, as far as it is needed here. */
export interface HotkeyLike {
	readonly modifiers: readonly string[];
	readonly key: string;
	// Set by some versions in place of the key.
	readonly code?: string;
}

// What Obsidian calls a key while a letter is put together, as in Korean: the system says no more.
const COMPOSING = 'Key229';

/** The name of a key by its place on the keyboard, whatever it types: with Korean input, T types ㅅ. */
export function nameOf({ code, key }: KeyPress): string {
	return /^(?:Key|Digit)(.)$/.exec(code)?.[1] ?? { BracketLeft: '[', BracketRight: ']', Quote: '\'' }[code] ?? (code || key);
}

/** Whether a key press is one of the keys that Obsidian has for a command, which it compares in this way itself. `named` is the key as Obsidian names it, whatever it types. */
export function isHotkey(press: KeyPress, named: string, hotkeys: readonly HotkeyLike[], mac: boolean): boolean {
	const held = [press.ctrlKey && 'Ctrl', press.altKey && 'Alt', press.shiftKey && 'Shift', press.metaKey && 'Meta'].filter(Boolean).sort().join();
	const name = named === COMPOSING ? nameOf(press) : named;
	return hotkeys.some(({ modifiers, key, code }) => {
		const wanted = modifiers.map((modifier) => modifier === 'Mod' ? (mac ? 'Meta' : 'Ctrl') : modifier);
		const base = code?.replace(/^Key/, '') ?? key;
		return [...new Set(wanted)].sort().join() === held && (base === name || base.toLowerCase() === press.key.toLowerCase());
	});
}

const MODIFIERS: Record<string, string> = {
	ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', option: 'Alt', shift: 'Shift', cmd: 'Meta', command: 'Meta', meta: 'Meta', win: 'Meta',
};
const NAMES: Record<string, string> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', pageup: 'PageUp', pagedown: 'PageDown', '"': '\'' };

/** The keys in a line such as `Ctrl+Shift+T, F12`, as the settings of the plugin had them until 0.8. */
export function hotkeysIn(line: string): HotkeyLike[] {
	return line.split(',').map((one) => one.trim()).filter(Boolean).map((one) => {
		const parts = one.toLowerCase().split('+').map((part) => part.trim()), base = parts.pop()!;
		return { modifiers: parts.map((part) => MODIFIERS[part] ?? part), key: NAMES[base] ?? base.charAt(0).toUpperCase() + base.slice(1) };
	});
}
