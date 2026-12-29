import { FileView, Notice, Plugin, TextFileView } from 'obsidian';
import type { Hotkey, Modifier } from 'obsidian';
import { hotkeysOf, moveKeys, passOn } from './hotkeys';
import type { PluginCommand } from './hotkeys';
import { isHotkey, nameOf } from './keys';
import { Panes } from './panes';
import type { PanesHost } from './panes';
import { SYSTEM } from './session';
import { SettingsPage } from './settings-tab';
import { DEFAULT_SETTINGS, changedOnes } from './settings';
import type { Settings } from './settings';

// Those of a terminal have Ctrl+Shift on every system: a shell has keys with Ctrl alone, and Obsidian has the same ones
// for its own tabs.
const inTerminal = (key: string): Pick<PluginCommand, 'hotkeys' | 'place'> => ({ hotkeys: [keyOf(key, 'Ctrl', 'Shift')], place: 'terminal' });
const keyOf = (key: string, ...modifiers: Modifier[]): Hotkey => ({ modifiers, key });

export default class InsideTabTerminalPlugin extends Plugin implements PanesHost {
	override settings = DEFAULT_SETTINGS;
	readonly commands: PluginCommand[] = [];
	private readonly panes = new Panes(this);

	override async onload(): Promise<void> {
		await this.readSettings();
		this.addChild(this.panes);
		this.addSettingTab(new SettingsPage(this.app, this));
		const { panes } = this, can = () => panes.seen() !== undefined;
		this.command('Show or hide the terminal', { id: 'toggle', hotkeys: [keyOf('F12', 'Alt')], run: () => void panes.toggle() });
		// Cmd+Esc on a Mac, and the key of Windows or Super elsewhere: Ctrl+Esc is the start menu.
		this.command('Go from the terminal to the note, or back', { id: 'focus', hotkeys: [keyOf('Escape', 'Meta')], can, run: () => panes.cross() });
		this.command('New terminal', { id: 'new', ...inTerminal('T'), run: () => void panes.add() });
		this.command('Close the terminal', { id: 'close', ...inTerminal('W'), yields: true, can, run: () => panes.closeSeen() });
		this.command('Next terminal', { id: 'next', ...inTerminal('PageDown'), repeatable: true, can, run: () => panes.seen()?.step(1) });
		this.command('Previous terminal', { id: 'previous', ...inTerminal('PageUp'), repeatable: true, can, run: () => panes.seen()?.step(-1) });
		this.command('Make the terminal higher', { id: 'higher', ...inTerminal('ArrowUp'), repeatable: true, can, run: () => panes.seen()?.resize(1) });
		this.command('Make the terminal lower', { id: 'lower', ...inTerminal('ArrowDown'), repeatable: true, can, run: () => panes.seen()?.resize(-1) });
		// Its key types " with Shift.
		this.command('Maximize the terminal, or give it back its height', { id: 'maximize', ...inTerminal('\''), run: () => void panes.maximize() });
		this.command('Find in the terminal', { id: 'find', ...inTerminal('F'), can, run: () => panes.find() });
		// Ctrl+R is a key of the shell as well, and elsewhere than on a Mac of many an editor.
		this.command('Run the file in the terminal', { id: 'run-file', place: 'note', hotkeys: [keyOf('F10', 'Shift'), ...SYSTEM === 'mac' ? [keyOf('R', 'Ctrl')] : []], can: () => this.fileView() !== null, run: () => this.runFile() });
		this.command('Run the selected text or the line in the terminal', { id: 'run-text', place: 'note', hotkeys: [keyOf('F9', 'Shift')], run: () => this.runText() });
		this.register(passOn(this.app, (id) => this.commands.some((command) => command.id === id && this.passes(command))));
		await this.takeOldKeys();
	}

	/** Obsidian calls this when sync or another program has written the settings file. */
	override async onExternalSettingsChange(): Promise<void> {
		await this.readSettings();
		this.panes.refresh();
	}

	changeSettings(changed: Partial<Settings>): Promise<void> {
		this.settings = { ...this.settings, ...changed };
		this.panes.refresh();
		return this.saveData(changedOnes(this.settings));
	}

	private command(name: string, command: PluginCommand): void {
		const { id } = this.addCommand({
			id: command.id,
			name,
			// A terminal without keys is none. They take nothing from Obsidian or another plugin: see `passes`.
			hotkeys: command.hotkeys,
			repeatable: command.repeatable,
			checkCallback: (asking) => {
				if (!(command.can?.() ?? true)) return false;
				if (!asking) command.run();
				return true;
			},
		});
		// Obsidian puts the name of the plugin before both.
		this.commands.push({ ...command, id });
	}

	/** Whether a key of a command that is pressed outside of a terminal is not for it: it has nothing to do there, or came with that key only for terminals. */
	private passes(command: PluginCommand): boolean {
		const { event } = activeWindow as { event?: Event };
		if (event?.type !== 'keydown' || this.panes.focused()) return false;
		const evt = event as KeyboardEvent, is = (hotkeys: Hotkey[]) => isHotkey(evt, nameOf(evt), hotkeys, SYSTEM === 'mac');
		return is(hotkeysOf(this.app, command)) && ((command.place === 'terminal' && is(command.hotkeys)) || !(command.can?.() ?? true));
	}

	/** Gives the commands the keys that the settings had until 0.8. */
	private async takeOldKeys(): Promise<void> {
		const left = await moveKeys(this.app, this.commands, { ...this.settings });
		if (!left) return;
		this.settings = left as unknown as Settings;
		await this.saveData(changedOnes(this.settings));
	}

	private async readSettings(): Promise<void> {
		this.settings = { ...DEFAULT_SETTINGS, ...await this.loadData() as Partial<Settings> | null };
	}

	/** The view of the tab that one works in, if it shows a file. */
	private fileView(): FileView | null {
		const view = this.app.workspace.getMostRecentLeaf()?.view;
		return view instanceof FileView && view.file ? view : null;
	}

	/** Runs the file of the tab, saved before. */
	private runFile(): void {
		const view = this.fileView();
		if (view) void this.run(view);
	}

	/** Runs what is selected in the tab that one works in, or the line that the cursor is in. */
	private runText(): void {
		const leaf = this.app.workspace.getMostRecentLeaf();
		if (leaf) void this.panes.runChosen(leaf);
	}

	private async run(view: FileView): Promise<void> {
		const file = view.file!;
		if (view instanceof TextFileView) await view.save();
		if (!await this.panes.runFile(view.leaf, file)) {
			new Notice(`No command runs a .${file.extension} file. Add one in the settings of ${this.manifest.name}.`);
		}
	}
}
