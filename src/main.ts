import { FileView, Notice, Plugin, TextFileView } from 'obsidian';
import type { Command } from 'obsidian';
import type { PluginCommand } from './hotkeys';
import { isOneOf } from './keys';
import { Panes } from './panes';
import type { PanesHost } from './panes';
import { SettingsPage } from './settings-tab';
import { DEFAULT_SETTINGS, changedOnes } from './settings';
import type { Settings } from './settings';

export default class InsideTabTerminalPlugin extends Plugin implements PanesHost {
	override settings = DEFAULT_SETTINGS;
	readonly commands: PluginCommand[] = [];
	private readonly panes = new Panes(this);

	override async onload(): Promise<void> {
		await this.readSettings();
		this.addChild(this.panes);
		this.addSettingTab(new SettingsPage(this.app, this));
		this.command({ id: 'toggle', name: 'Show or hide the terminal', callback: () => void this.panes.toggle() });
		this.command({ id: 'new', name: 'New terminal', callback: () => void this.panes.add() });
		this.command({
			id: 'run-file',
			name: 'Run the file in the terminal',
			checkCallback: (asking) => asking ? this.fileView() !== null : this.runFile(),
		});
		this.command({ id: 'run-text', name: 'Run the selected text or the line in the terminal', callback: () => this.runText() });
		this.command({ id: 'find', name: 'Find in the terminal', callback: () => this.panes.find() });
		this.command({ id: 'higher', name: 'Make the terminal higher', repeatable: true, callback: () => this.panes.resize(1) });
		this.command({ id: 'lower', name: 'Make the terminal lower', repeatable: true, callback: () => this.panes.resize(-1) });
		this.command({ id: 'maximize', name: 'Maximize the terminal, or give it back its height', callback: () => void this.panes.maximize() });
		const keys = this.app.scope.register(null, null, (evt) => {
			if (isOneOf(evt, this.settings.toggleKeys)) void this.panes.toggle();
			else if (isOneOf(evt, this.settings.runTextKeys)) this.runText();
			else if (!isOneOf(evt, this.settings.runKeys) || !this.runFile()) return undefined;
			return false;
		});
		this.register(() => this.app.scope.unregister(keys));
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

	private command(command: Command): void {
		// Obsidian puts the name of the plugin before both.
		const { name } = command;
		this.commands.push({ id: this.addCommand(command).id, name });
	}

	private async readSettings(): Promise<void> {
		this.settings = { ...DEFAULT_SETTINGS, ...await this.loadData() as Partial<Settings> | null };
	}

	/** The view of the tab that one works in, if it shows a file. */
	private fileView(): FileView | null {
		const view = this.app.workspace.getMostRecentLeaf()?.view;
		return view instanceof FileView && view.file ? view : null;
	}

	/** Runs the file of the tab, saved before; false when it shows none. */
	private runFile(): boolean {
		const view = this.fileView();
		if (view) void this.run(view);
		return view !== null;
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
