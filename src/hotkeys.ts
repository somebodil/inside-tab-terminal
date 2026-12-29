// The keys of the commands, as Obsidian has them in its settings under Hotkeys. Its API lets a plugin name the ones
// that a command comes with, and no more: what one made of them is asked for behind it.
import type { App, Hotkey } from 'obsidian';
import { hotkeysIn } from './keys';

/** A command of this plugin. */
export interface PluginCommand {
	/** As Obsidian knows it. */
	readonly id: string;
	/** The keys that it comes with. */
	readonly hotkeys: Hotkey[];
	/**
	 * Where these keys are its own, if not everywhere: in the other place they are left to the shell, or to Obsidian and
	 * its other plugins. Keys that one gives it work in both.
	 */
	readonly place?: 'terminal' | 'note';
	/** Whether it leaves a key without Cmd and Shift, such as one with Ctrl alone, to a program that has the whole screen. */
	readonly yields?: boolean;
	/** Whether a key that is held does it again and again. */
	readonly repeatable?: boolean;
	/** Whether there is something to do it with, when it needs that. */
	can?(): boolean;
	run(): void;
}

interface HotkeyManager {
	getHotkeys?(id: string): unknown;
	getDefaultHotkeys?(id: string): unknown;
	setHotkeys?(id: string, hotkeys: Hotkey[]): void;
	save?(): Promise<void>;
}

const managerOf = (app: App) => (app as { hotkeyManager?: HotkeyManager }).hotkeyManager;

/** The keys of a command by now: those that one gave it, also when that is none, and else those that it comes with. */
export function hotkeysOf(app: App, { id, hotkeys }: Pick<PluginCommand, 'id' | 'hotkeys'>): Hotkey[] {
	const manager = managerOf(app), now = manager?.getHotkeys?.(id) ?? manager?.getDefaultHotkeys?.(id);
	// A version of Obsidian that keeps them in another way.
	if (!Array.isArray(now)) return hotkeys;
	return now.filter((hotkey: Partial<Hotkey> | null) => typeof hotkey?.key === 'string' && Array.isArray(hotkey.modifiers)) as Hotkey[];
}

/**
 * Has Obsidian go on to the next command with the key that is pressed, or leave the key to the page, when `passes` says so of
 * the one that it is at. By itself it takes a key for done with the first command that has it, even when that says that it
 * cannot run. Gives what undoes this.
 */
export function passOn(app: App, passes: (id: string) => boolean): () => void {
	const { commands } = app as { commands?: { findCommand?: (id: string) => unknown } };
	const find = commands?.findCommand;
	if (!commands || !find) return () => {};
	const own = Object.hasOwn(commands, 'findCommand');
	const patched = (id: string) => passes(id) ? undefined : find.call(commands, id);
	commands.findCommand = patched;
	return () => {
		// Another plugin may have done the same meanwhile: then this one stays below it, and does nothing more.
		if (commands.findCommand !== patched) passes = () => false;
		else if (own) commands.findCommand = find;
		else delete commands.findCommand;
	};
}

/**
 * Until 0.8 the settings of the plugin had keys of their own. Those that one had changed are given to the commands once,
 * unless these have some already. Gives what is left of the settings, or null when nothing was moved.
 */
export async function moveKeys(app: App, commands: readonly PluginCommand[], settings: Record<string, unknown>): Promise<Record<string, unknown> | null> {
	const manager = managerOf(app), left = { ...settings };
	if (!manager?.getHotkeys || !manager.setHotkeys || !manager.save) return null;
	for (const [name, short] of Object.entries(OLD)) {
		const keys = settings[name], command = commands.find(({ id }) => id.endsWith(`:${short}`));
		if (typeof keys !== 'string' || !command) continue;
		if (!manager.getHotkeys(command.id)) manager.setHotkeys(command.id, hotkeysIn(keys) as Hotkey[]);
		delete left[name];
	}
	if (Object.keys(left).length === Object.keys(settings).length) return null;
	await manager.save();
	return left;
}

// What the settings called them.
const OLD: Record<string, string> = {
	toggleKeys: 'toggle', newKeys: 'new', closeKeys: 'close', nextKeys: 'next', previousKeys: 'previous', higherKeys: 'higher',
	lowerKeys: 'lower', maximizeKeys: 'maximize', findKeys: 'find', runKeys: 'run-file', runTextKeys: 'run-text',
};
