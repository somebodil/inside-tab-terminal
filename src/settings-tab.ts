import { PluginSettingTab } from 'obsidian';
import type { App, Plugin, SettingDefinition, SettingDefinitionItem } from 'obsidian';
import { DEFAULT_SHELLS } from './panes';
import { DEFAULT_SETTINGS } from './settings';
import type { Settings } from './settings';

/** The plugin, as far as the settings tab needs it. */
interface SettingsOwner extends Plugin {
	readonly settings: Settings;
	changeSettings(changed: Partial<Settings>): Promise<void>;
}

const group = (heading: string, ...items: SettingDefinition[]): SettingDefinitionItem => ({ type: 'group', heading, items });

const text = (key: keyof Settings, name: string, desc: string, placeholder = ''): SettingDefinition => ({
	name, desc, control: { type: 'text', key, defaultValue: String(DEFAULT_SETTINGS[key]), placeholder },
});

const shell = (key: keyof Settings, system: string, original: string): SettingDefinition =>
	text(key, `Shell on ${system}`, `The command line that a new terminal starts on ${system}. Empty for ${original}.`, original);

const GROUPS = [
	group('Keys',
		text('toggleKeys', 'Show or hide the terminal', 'Keys are written as Ctrl+Shift+T, with Ctrl, Alt, Shift and Cmd. Separate several with commas.'),
		text('newKeys', 'In a terminal: one more beside it', 'Empty to leave the key to the shell.'),
		text('closeKeys', 'In a terminal: close it', 'Empty to leave the key to the shell. A program that has the whole screen, such as vim, still gets those with Ctrl.'),
		text('nextKeys', 'In a terminal: the next one', 'With one terminal only, the key goes to Obsidian.'),
		text('previousKeys', 'In a terminal: the one before', 'With one terminal only, the key goes to Obsidian.'),
		text('findKeys', 'In a terminal: find', 'Empty to leave the key to the shell.'),
		text('runKeys', 'Run the file in the terminal', 'In a terminal these keys go to the shell.'),
		text('runTextKeys', 'Run the selected text or the line in the terminal', 'In a terminal these keys go to the shell.'),
	),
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
		return GROUPS;
	}
}
