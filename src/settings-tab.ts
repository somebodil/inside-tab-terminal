import { PluginSettingTab } from 'obsidian';
import type { App, Plugin, SettingDefinition, SettingDefinitionItem } from 'obsidian';
import { hotkeysOf } from './hotkeys';
import type { PluginCommand } from './hotkeys';
import { DEFAULT_SHELLS } from './panes';
import { DEFAULT_SETTINGS, LONGEST } from './settings';
import type { Settings } from './settings';

/** The plugin, as far as the settings tab needs it. */
interface SettingsOwner extends Plugin {
	readonly settings: Settings;
	readonly commands: readonly PluginCommand[];
	changeSettings(changed: Partial<Settings>): Promise<void>;
}

const group = (heading: string, ...items: SettingDefinition[]): SettingDefinitionItem => ({ type: 'group', heading, items });

const text = (key: keyof Settings, name: string, desc: string, placeholder = ''): SettingDefinition => ({
	name, desc, control: { type: 'text', key, defaultValue: String(DEFAULT_SETTINGS[key]), placeholder },
});

const shell = (key: keyof Settings, system: string, original: string): SettingDefinition =>
	text(key, `Shell on ${system}`, `The command line that a new terminal starts on ${system}. Empty for ${original}.`, original);

const KEYS = [
	text('toggleKeys', 'Show or hide the terminal', 'In a note and in a terminal. Keys are written as Ctrl+Shift+T, with Ctrl, Alt, Shift and Cmd. Separate several with commas.'),
	text('newKeys', 'In a terminal: one more beside it', 'Empty to leave the key to the shell.'),
	text('closeKeys', 'In a terminal: close it', 'Empty to leave the key to the shell. A program that has the whole screen, such as vim, still gets a key with Ctrl alone.'),
	text('nextKeys', 'In a terminal: the next one', 'On Windows and Linux, Ctrl+PageDown goes to the next tab of Obsidian.'),
	text('previousKeys', 'In a terminal: the one before', 'On Windows and Linux, Ctrl+PageUp goes to the tab of Obsidian before.'),
	text('higherKeys', 'In a terminal: make it higher', 'The line above it can also be dragged.'),
	text('lowerKeys', 'In a terminal: make it lower', 'The line above it can also be dragged.'),
	text('maximizeKeys', 'In a terminal: give it all of the tab, or the height that it had', 'The note is covered, and stays as it is.'),
	text('findKeys', 'In a terminal: find', 'Empty to leave the key to the shell.'),
	text('runKeys', 'Run the file in the terminal', 'In a terminal these keys go to the shell.'),
	text('runTextKeys', 'Run the selected text or the line in the terminal', 'In a terminal these keys go to the shell.'),
];

const GROUPS = [
	group('Look',
		{
			name: 'Font size',
			desc: 'In pixels.',
			control: { type: 'slider', key: 'fontSize', defaultValue: DEFAULT_SETTINGS.fontSize, step: 1, min: 5, max: 30 },
		},
		text('fontFamily', 'Font', 'One font of your computer or several, separated by commas. Empty for the monospace font of Obsidian. A font whose letters are not all of one width is passed over: a terminal cannot use it.', 'JetBrains Mono'),
	),
	group('Shell',
		shell('shellMac', 'macOS', DEFAULT_SHELLS.mac),
		shell('shellWindows', 'Windows', DEFAULT_SHELLS.windows),
		shell('shellLinux', 'Linux', DEFAULT_SHELLS.linux),
		{
			name: 'Folder of a new terminal',
			desc: 'Where the shell starts.',
			control: { type: 'dropdown', key: 'folder', defaultValue: DEFAULT_SETTINGS.folder, options: { vault: 'The vault', file: 'The folder of the open file' } },
		},
		{
			name: 'Minutes that the terminals of a closed tab wait for it',
			desc: `What runs in them goes on, out of sight, and they come back when Obsidian opens the tab again, with "Undo close tab". Then they end. 0 to end them with the tab, at most ${LONGEST}. A change is for tabs that are closed from then on.`,
			control: { type: 'number', key: 'keepMinutes', defaultValue: DEFAULT_SETTINGS.keepMinutes, min: 0, max: LONGEST, step: 1 },
		},
		{
			name: 'Commands that run a file',
			desc: 'A line for each language: its extensions, a colon, and the command that "Run the file in the terminal" types, with {file} in place of the path.',
			control: { type: 'textarea', key: 'runCommands', defaultValue: DEFAULT_SETTINGS.runCommands, placeholder: 'py: python3 {file}', rows: 9 },
		},
	),
];

export class SettingsPage extends PluginSettingTab {
	private readonly owner: SettingsOwner;

	constructor(app: App, owner: SettingsOwner) {
		super(app, owner);
		this.owner = owner;
	}

	override getControlValue(key: string): unknown {
		return this.owner.settings[key as keyof Settings];
	}

	override setControlValue(key: string, value: unknown): Promise<void> {
		return this.owner.changeSettings({ [key]: value });
	}

	override getSettingDefinitions(): SettingDefinitionItem[] {
		// What is set under Hotkeys is asked for each time that the row is drawn.
		return [group('Keys', { name: 'Hotkeys of Obsidian', render: (setting) => { setting.setDesc(this.hotkeys()); } }, ...KEYS), ...GROUPS];
	}

	/** Says which commands have keys under Hotkeys. */
	private hotkeys(): string {
		const set = this.owner.commands.map(({ id, name }) => ({ name, keys: hotkeysOf(this.app, id).map(({ modifiers, key }) => [...modifiers, key].join('+')) })).filter(({ keys }) => keys.length > 0);
		return `Keys that you give the commands of this plugin under Hotkeys work in a note and in a terminal, beside those below. ${set.length === 0 ? 'None is set.' : `Set are ${set.map(({ name, keys }) => `${keys.join(', ')} (${name})`).join('; ')}.`}`;
	}
}
