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
	// How long the terminals of a closed tab wait for it, in minutes.
	keepMinutes: number;
	runCommands: string;

	// Keys, as keys.ts reads them.
	toggleKeys: string;
	newKeys: string;
	closeKeys: string;
	nextKeys: string;
	previousKeys: string;
	higherKeys: string;
	lowerKeys: string;
	maximizeKeys: string;
	findKeys: string;
	runKeys: string;
	runTextKeys: string;
}

/** The most minutes that the terminals of a closed tab wait: a day. */
export const LONGEST = 24 * 60;

export const DEFAULT_SETTINGS: Settings = {
	fontSize: 14,
	fontFamily: '',

	shellMac: '',
	shellWindows: '',
	shellLinux: '',
	folder: 'vault',
	keepMinutes: 30,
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
	// Those of a terminal have Ctrl+Shift on every system: a shell has keys with
	// Ctrl alone, and Obsidian has the same ones for its own tabs.
	newKeys: 'Ctrl+Shift+T',
	closeKeys: 'Ctrl+Shift+W',
	nextKeys: 'Ctrl+Shift+PageDown',
	previousKeys: 'Ctrl+Shift+PageUp',
	higherKeys: 'Ctrl+Shift+Up',
	lowerKeys: 'Ctrl+Shift+Down',
	maximizeKeys: 'Ctrl+Shift+\'',
	findKeys: 'Ctrl+Shift+F',
	// Elsewhere Ctrl+R is a key of many an editor.
	runKeys: Platform.isMacOS ? 'Shift+F10, Ctrl+R' : 'Shift+F10',
	runTextKeys: 'Shift+F9',
};

/** The settings that are not as they come, which are all that is saved: some come otherwise on another system. */
export function changedOnes(settings: Settings): Partial<Settings> {
	return Object.fromEntries(Object.entries(settings).filter(([key, value]) => value !== DEFAULT_SETTINGS[key as keyof Settings]));
}
