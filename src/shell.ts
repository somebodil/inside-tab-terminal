// A shell with a terminal of its own (a pseudo terminal), so that programs
// that draw the whole screen run in it. The plugin carries no binary for it:
// it takes what the system has, `script` on a Mac and Linux, and on Windows the
// console that conpty.ts asks for.
import { execFile, spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { CONPTY } from './conpty.ts';

export type System = 'mac' | 'windows' | 'linux';

/**
 * What the terminal tells of its shell by an escape code of this number (OSC):
 * `<mark>;tty;<device> <process>` once, and `<mark>;exit;<code>`. The mark is
 * another one for every shell: without it, it is only something that a program
 * printed.
 */
export const TOLD = 7777;

/** A program to start, with its arguments and what it adds to the environment. */
export interface Start {
	program: string;
	args: string[];
	env: Record<string, string | undefined>;
	/** Where it runs, if not in the folder of the shell. */
	cwd?: string;
}

const quoted = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

/** How a shell is started: `command` is a line as one types it, such as `bash -l`, and `mark` what tells its codes from those of others. */
export function startOf(command: string, folder: string, system: System, columns: number, rows: number, env: Record<string, string | undefined>, mark: string): Start {
	const own: Start['env'] = {
		TERM: 'xterm-256color',
		COLORTERM: 'truecolor',
		TERM_PROGRAM: 'inside-tab-terminal',
		// Of the terminal that Obsidian itself was started from, if it was.
		TERM_SESSION_ID: undefined,
		TERM_PROGRAM_VERSION: undefined,
	};
	if (system === 'windows') {
		// What Node.js starts there, Windows ends in the moment in which Obsidian is
		// killed, but not what that has started. So PowerShell is started by `cmd`:
		// it hears the end of its input, and closes the console as it always does.
		const run = "$ErrorActionPreference = 'Stop'; Add-Type -TypeDefinition $env:TERMINAL_CONSOLE; exit [TerminalConsole]::Run()";
		return {
			program: 'cmd.exe',
			args: ['/d', '/s', '/c', `"powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "${run}""`],
			// `cmd` cannot be in a folder of the network, and says so.
			cwd: env.SystemRoot ?? 'C:\\Windows',
			env: {
				...own,
				TERMINAL_CONSOLE: CONPTY,
				TERMINAL_FOLDER: folder,
				// UTF-8, as most tools of programming write, whatever the language of Windows.
				TERMINAL_COMMAND: `cmd.exe /d /c "chcp 65001 >nul & ${command}"`,
				TERMINAL_COLUMNS: String(columns),
				TERMINAL_ROWS: String(rows),
			},
		};
	}
	// An app that was not started from a terminal has no language, and bash
	// then takes apart what is not English.
	if (!env.LC_ALL && !env.LC_CTYPE && !env.LANG) own.LC_CTYPE = system === 'mac' ? 'UTF-8' : 'C.UTF-8';
	own.BASH_SILENCE_DEPRECATION_WARNING = '1';
	const size = `stty columns ${columns} rows ${rows}`;
	const tell = (what: string, value: string) => `printf '\\033]${TOLD};${mark};${what};%s\\007' "${value}"`;
	// The shell takes the place of the process that tells this.
	const tty = tell('tty', '$(tty) $$');
	// `script` takes no socket for its input, which is what Node.js gives, so
	// `cat` hands it on through a pipe. The code comes after the shell has
	// ended, and then `cat` still waits: the end of the input ends it. That is
	// also all that is heard of an Obsidian that was killed, and hangs up
	// everything here: by itself `script` would stay, and the shell with it.
	const input = (first = '') => `{ cat; ${first}kill -HUP 0; }`;
	if (system === 'mac') {
		return {
			program: '/bin/sh',
			args: ['-c', `${input()} | { /usr/bin/script -q /dev/null /bin/sh -c "$0"; ${tell('exit', '$?')}; }`, `${size}; ${tty}; exec ${command}`],
			env: own,
		};
	}
	// This `script` runs its command with $SHELL, and turns the echo off when
	// its own input is no terminal.
	// Hung up itself, it does not pass that on: depending on its version it
	// stays, or kills the shell and leaves what runs in the background. So the
	// session of the shell is hung up before it.
	const session = 'pgrep -g 0 -x script | xargs -r pgrep -P | xargs -r pkill -HUP -s; ';
	const inner = `${size} echo; ${tty}; SHELL=${quoted(env.SHELL ?? '/bin/sh')}; export SHELL; exec ${command}`;
	return {
		program: '/bin/sh',
		args: ['-c', `${input(session)} | { SHELL=/bin/sh script -qefc "$0" /dev/null; ${tell('exit', '$?')}; }`, inner],
		env: own,
	};
}

/** A frame of the input of conpty.ts. */
export function frame(kind: 0 | 1 | 2, bytes: Uint8Array): Uint8Array {
	const framed = new Uint8Array(5 + bytes.length);
	framed[0] = kind;
	new DataView(framed.buffer).setInt32(1, bytes.length, true);
	framed.set(bytes, 5);
	return framed;
}

/** The size of a console as conpty.ts reads it. */
export function sizeBytes(columns: number, rows: number): Uint8Array {
	const bytes = new Uint8Array(4), view = new DataView(bytes.buffer);
	view.setInt16(0, columns, true);
	view.setInt16(2, rows, true);
	return bytes;
}

/**
 * A sign that is neither ASCII nor a letter, such as an arrow, a curly quote or an emoji. As text, the console of Windows
 * makes Alt and digits of it, which PowerShell drops.
 */
// eslint-disable-next-line no-control-regex -- all of ASCII
const NO_KEY = /[^\x00-\x7f\p{L}]/u;

/** The name of the shell that a line starts, without its folder. */
function nameOf(command: string): string {
	const shell = /^\s*(?:"([^"]+)"|(\S+))/.exec(command);
	return (shell?.[1] ?? shell?.[2] ?? '').split(/[\\/]/).pop()!.toLowerCase().replace(/\.exe$/, '');
}

const isPowerShell = (name: string) => name === 'powershell' || name === 'pwsh';

/**
 * The line that starts a shell in a folder. PowerShell takes square brackets in
 * its name for a pattern, finds no such folder, and starts in another one, so
 * it has to go there by itself. A line that already says what PowerShell runs
 * or where stays as it is.
 */
export function lineIn(folder: string, command: string): string {
	if (!isPowerShell(nameOf(command)) || !/[[\]]/.test(folder)) return command;
	if (/\s[-/](c|com\w*|e|ec|en\w*|f\w*|wd|wo\w*)(?=[\s:]|$)|\.ps1\b/i.test(command)) return command;
	return `${command} -NoExit -Command Set-Location -LiteralPath ([Environment]::CurrentDirectory)`;
}

/** A path as one word of a line for the shell that `command` starts: as it is, or in quotes when a sign in it means something there. */
export function shellWord(path: string, command: string): string {
	const name = nameOf(command), windows = isPowerShell(name) || name === 'cmd';
	if ((windows ? /^[\w:\\./-]+$/ : /^[\w@%+=:,./-]+$/).test(path)) return path;
	// Any of these ends a text in quotes there, and two of them are one in it.
	if (isPowerShell(name)) return `'${path.replace(/['‘’‚‛]/g, '$&$&')}'`;
	if (name === 'cmd') return `"${path}"`;
	return quoted(path);
}

export interface ShellEvents {
	shown(bytes: Uint8Array): void;
	/** It is over, with the code of the shell on Windows (elsewhere the terminal tells it), or why it did not start. */
	ended(code: number | null, error?: string): void;
}

/** A shell that runs. */
export class Shell {
	private process: ChildProcessWithoutNullStreams | null = null;
	private readonly mark = randomUUID();
	// Its device, and the process of the shell, which is also the number of its session, while it runs.
	private device = '';
	private leader = '';
	private size: [number, number];
	private sizing = false;
	private readonly system: System;

	constructor(system: System, columns: number, rows: number) {
		this.system = system;
		this.size = [columns, rows];
	}

	start(command: string, folder: string, events: ShellEvents): void {
		const { program, args, env, cwd = folder } = startOf(lineIn(folder, command), folder, this.system, ...this.size, process.env, this.mark);
		const child = this.process = spawn(program, args, {
			cwd,
			env: { ...process.env, ...env },
			windowsHide: true,
			// The quotes are there already.
			windowsVerbatimArguments: true,
			// A group of its own, to end all of it at once.
			detached: this.system !== 'windows',
		});
		let over = false;
		const end = (code: number | null, error?: string) => {
			if (over) return;
			over = true;
			this.process = null;
			events.ended(this.system === 'windows' ? code : null, error);
		};
		child.stdout.on('data', (bytes: Uint8Array) => events.shown(bytes));
		child.stderr.on('data', (bytes: Uint8Array) => events.shown(bytes));
		// Typed while it ends.
		child.stdin.on('error', () => {});
		child.on('error', (error) => end(null, error.message));
		child.on('close', (code) => end(code));
	}

	/** Takes what came with a code of the number `TOLD`. Gives the code of the shell once that has ended, and else null. */
	told(text: string): number | null {
		const [mark, what, value = ''] = text.split(';');
		if (mark !== this.mark) return null;
		if (what === 'exit') {
			// Both numbers are free for others from now on.
			this.device = this.leader = '';
			this.end();
			return Number(value) || 0;
		}
		const [, device, leader] = /^(\/dev\/[\w/]+) (\d+)$/.exec(value) ?? [];
		if (what !== 'tty' || !device) return null;
		// From now on its size can be changed.
		this.device = device;
		this.leader = leader;
		this.sendSize();
		return null;
	}

	/** Types text, or the bytes of what a terminal reports. */
	type(typed: string | Uint8Array): void {
		const windows = this.system === 'windows';
		const bytes = typeof typed === 'string' ? new TextEncoder().encode(typed) : typed;
		this.process?.stdin.write(windows ? frame(typeof typed === 'string' && NO_KEY.test(typed) ? 2 : 0, bytes) : bytes);
	}

	resize(columns: number, rows: number): void {
		if (columns === this.size[0] && rows === this.size[1]) return;
		this.size = [columns, rows];
		this.sendSize();
	}

	/** Ends it: at the end of the input everything closes by itself, and what holds on is hung up. */
	end(): void {
		const child = this.process;
		if (!child) return;
		child.stdin.end();
		if (this.system === 'windows' || child.pid === undefined) return;
		// The `script` of Linux ends its shell in a way that leaves what runs in
		// its background, so all of the session of the shell is hung up, too. Not
		// all that has this terminal: a container has numbers of its own for its
		// terminals, and one that is over leaves its number to the next.
		if (this.system === 'linux' && this.leader) execFile('pkill', ['-HUP', '-s', this.leader], () => {});
		try {
			process.kill(-child.pid, 'SIGHUP');
		} catch {
			// It has ended by itself.
		}
	}

	private sendSize(): void {
		if (!this.process) return;
		const [columns, rows] = this.size;
		if (this.system === 'windows') {
			this.process.stdin.write(frame(1, sizeBytes(columns, rows)));
			return;
		}
		// One at a time: the last one that is done has to be the last size.
		if (!this.device || this.sizing) return;
		this.sizing = true;
		const { size } = this;
		execFile('stty', [this.system === 'mac' ? '-f' : '-F', this.device, 'columns', String(columns), 'rows', String(rows)], () => {
			this.sizing = false;
			if (this.size !== size) this.sendSize();
		});
	}
}
