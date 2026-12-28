import { Platform } from 'obsidian';

export interface Settings {
	fontSize: number;
	// Empty for the monospace font of Obsidian.
	fontFamily: string;

	// The command line of the shell, one of each system, as the settings may be
	// synced from one to another; empty for the shell that the system has.
	shellMac: string;
	shellWindows: string;
	shellLinux: string;
	folder: 'vault' | 'file';
	runCommands: string;

	// Keys, as keys.ts reads them.
	toggleKeys: string;
	newKeys: string;
	closeKeys: string;
	nextKeys: string;
	previousKeys: string;
	higherKeys: string;
	lowerKeys: string;
	findKeys: string;
	runKeys: string;
	runTextKeys: string;
}

export const DEFAULT_SETTINGS: Settings = {
	fontSize: 14,
	fontFamily: '',

	shellMac: '',
	shellWindows: '',
	shellLinux: '',
	folder: 'vault',
	runCommands: [
		'py: python3 {file}',
		'js, mjs, cjs, ts, mts: node {file}',
		'sh, bash: bash {file}',
		'ps1: powershell -ExecutionPolicy Bypass -File {file}',
		'go: go run {file}',
		'rb: ruby {file}',
		'php: php {file}',
		'lua: lua {file}',
		'java: java {file}',
	].join('\n'),

	toggleKeys: 'Alt+F12',
	newKeys: 'Ctrl+Shift+T, Cmd+T',
	closeKeys: 'Ctrl+W, Cmd+W',
	nextKeys: Platform.isMacOS ? 'Cmd+]' : 'Ctrl+PageDown',
	previousKeys: Platform.isMacOS ? 'Cmd+[' : 'Ctrl+PageUp',
	higherKeys: Platform.isMacOS ? 'Cmd+Shift+Up' : 'Ctrl+Shift+Up',
	lowerKeys: Platform.isMacOS ? 'Cmd+Shift+Down' : 'Ctrl+Shift+Down',
	// Elsewhere Ctrl+F is a key of the shell.
	findKeys: Platform.isMacOS ? 'Cmd+F' : 'Ctrl+Shift+F',
	// Elsewhere Ctrl+R is a key of many an editor.
	runKeys: Platform.isMacOS ? 'Shift+F10, Ctrl+R' : 'Shift+F10',
	runTextKeys: 'Shift+F9',
};

/** The settings that are not as they come, which are all that is saved: some come otherwise on another system. */
export function changedOnes(settings: Settings): Partial<Settings> {
	return Object.fromEntries(Object.entries(settings).filter(([key, value]) => value !== DEFAULT_SETTINGS[key as keyof Settings]));
}
