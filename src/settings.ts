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
};

/** The settings that are not as they come, which are all that is saved. */
export function changedOnes(settings: Settings): Partial<Settings> {
	return Object.fromEntries(Object.entries(settings).filter(([key, value]) => value !== DEFAULT_SETTINGS[key as keyof Settings]));
}
