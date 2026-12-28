// The keys that one gives a command in the settings of Obsidian, under Hotkeys.
import type { App, Hotkey } from 'obsidian';

/** A command of this plugin: as Obsidian knows it, and what it is called here. */
export interface PluginCommand {
	readonly id: string;
	readonly name: string;
}

/**
 * The keys of a command, as they are now. The API of Obsidian does not have
 * them: a version that keeps them in another way has none here, and the keys in
 * the settings of the plugin work all the same.
 */
export function hotkeysOf(app: App, command: string): Hotkey[] {
	const { hotkeyManager } = app as { hotkeyManager?: { getHotkeys?(id: string): unknown } };
	const hotkeys = hotkeyManager?.getHotkeys?.(command);
	if (!Array.isArray(hotkeys)) return [];
	return hotkeys.filter((hotkey: Partial<Hotkey> | null) => typeof hotkey?.key === 'string' && Array.isArray(hotkey.modifiers)) as Hotkey[];
}
