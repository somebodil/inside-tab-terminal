import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { Shell, TOLD, frame, lineIn, runLine, shellWord, sizeBytes, startOf } from './shell.ts';
import type { System } from './shell.ts';

const HERE: System = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';
const COMMAND = HERE === 'windows' ? 'cmd.exe /d' : 'bash --norc --noprofile';

/** Waits until something is so, ten seconds at most. */
async function wait(is: () => unknown, what: () => string): Promise<void> {
	for (const start = Date.now(); Date.now() - start < 10_000;) {
		if (is()) return;
		await new Promise((r) => setTimeout(r, 5));
	}
	throw new Error(what());
}

/** A shell that runs, what it showed, and a way to wait for something in it. `hears` says what it is told of the codes that it showed. */
async function run(command = COMMAND, hears = /./) {
	const shell = new Shell(HERE, 91, 21);
	let shown = '', heard = 0, code: number | null = null, over: string | true | null = null;
	const decoder = new TextDecoder();
	shell.start(command, process.cwd(), {
		shown: (bytes) => {
			shown += decoder.decode(bytes, { stream: true });
			const codes = shown.split('\x07').slice(0, -1);
			for (const told of codes.slice(heard).map((part) => part.split(`\x1b]${TOLD};`)[1])) if (told && hears.test(told)) code = shell.told(told) ?? code;
			heard = codes.length;
		},
		ended: (_code, error) => { over = error ?? true; },
	});
	const sees = (what: RegExp | 'end') => wait(() => what === 'end' ? over : what.test(shown), () => `no ${String(what)} in ${JSON.stringify(shown)}`);
	return { shell, until: sees, shown: () => shown, code: () => code, type: (text: string) => shell.type(new TextEncoder().encode(text)) };
}

test('a shell has a terminal of the size asked for, takes a new size, and tells its code', { skip: HERE === 'windows' }, async () => {
	const { shell, until, type, shown } = await run();
	type('stty size; echo 한글 | cat; [ -t 0 ] && echo is-a-terminal\r');
	await until(/21 91\r?\n한글\r?\nis-a-terminal/);
	shell.resize(133, 44);
	await new Promise((r) => setTimeout(r, 300));
	type('stty size\r');
	await until(/44 133/);
	type('sleep 20\r');
	await new Promise((r) => setTimeout(r, 200));
	type('\x03');
	type('exit 3\r');
	await until('end');
	assert.match(shown(), /;exit;3\b/);
});

test('a shell that is ended takes what runs in it along', { skip: HERE === 'windows' }, async () => {
	const { shell, until, type, shown } = await run();
	type('sleep 47 & echo "pid=$!."; wait\r');
	await until(/pid=\d+\./);
	const pid = Number(/pid=(\d+)\./.exec(shown())![1]);
	shell.end();
	await until('end');
	await new Promise((r) => setTimeout(r, 300));
	assert.throws(() => process.kill(pid, 0));
});

test('and so does one whose Obsidian was killed: all it hears is the end of its input', { skip: HERE === 'windows' }, async () => {
	const { shell, until, type, shown } = await run();
	type('sleep 47 & echo "pids=$!.$$."; wait\r');
	await until(/pids=\d+\.\d+\./);
	const pids = /pids=(\d+)\.(\d+)\./.exec(shown())!.slice(1).map(Number);
	(shell as unknown as { process: ChildProcess }).process.stdin!.end();
	await until('end');
	await new Promise((r) => setTimeout(r, 300));
	for (const pid of pids) assert.throws(() => process.kill(pid, 0));
});

test('it leaves alone what another terminal of the same number has, when its shell is over', { skip: HERE !== 'linux' }, async () => {
	const { shell, until, type, shown } = await run(COMMAND, /;tty;/);
	await until(/;tty;/);
	const device = /;tty;(\S+)/.exec(shown())![1];
	type('exit\r');
	await until(/;exit;0/);
	await wait(() => !existsSync(device), () => `${device} is still there`);
	// Not every `tty` ends its line.
	const other = spawn('script', ['-qec', 'echo "$(tty)"; exec sleep 48', '/dev/null'], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, SHELL: '/bin/sh' } });
	let itsDevice = '', ended = false;
	other.stdout.on('data', (bytes: Uint8Array) => { itsDevice += new TextDecoder().decode(bytes); });
	other.on('exit', () => { ended = true; });
	try {
		await wait(() => itsDevice.includes('\n'), () => `no terminal in ${JSON.stringify(itsDevice)}`);
		assert.equal(itsDevice.trim(), device);
		shell.end();
		await until('end');
		await new Promise((r) => setTimeout(r, 500));
		assert.equal(ended, false);
	} finally {
		other.kill('SIGKILL');
	}
});

test('only its own codes tell of a shell, whatever a program prints', { skip: HERE === 'windows' }, async () => {
	const { shell, until, type, shown, code } = await run();
	await until(/;tty;/);
	type("printf '\\033]7777;exit;5\\007\\033]7777;x;exit;5\\007\\033]7777;tty;/dev/null 1\\007'; echo st''ill\r");
	await until(/still/);
	await new Promise((r) => setTimeout(r, 300));
	const forged = code();
	type('exit 3\r');
	await until('end').finally(() => shell.end());
	assert.match(shown(), /\]7777;x;exit;5/);
	assert.equal(forged, null);
	assert.equal(code(), 3);
	assert.notEqual(new Shell(HERE, 1, 1)['mark'], new Shell(HERE, 1, 1)['mark']);
});

test('a shell that is not there says so and ends', { skip: HERE === 'windows' }, async () => {
	const { until, shown } = await run('/no/such-shell');
	await until('end');
	assert.match(shown(), /such-shell/);
	assert.match(shown(), /exit;(126|127)/);
});

test('a path is one word in every shell', () => {
	assert.equal(shellWord("/a b/it's.py", 'bash -l'), `'/a b/it'\\''s.py'`);
	assert.equal(shellWord("C:\\a b\\it's.py", 'powershell.exe -NoLogo'), "'C:\\a b\\it''s.py'");
	assert.equal(shellWord('C:\\a.py', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoLogo'), 'C:\\a.py');
	assert.equal(shellWord('C:\\a b.py', 'cmd'), '"C:\\a b.py"');
	assert.equal(shellWord('C:\\a&b.py', 'cmd.exe /d'), '"C:\\a&b.py"');
	assert.equal(shellWord('C:\\a,$b.py', 'pwsh'), "'C:\\a,$b.py'");
	assert.equal(shellWord('/a/b-c_1.py', 'zsh'), '/a/b-c_1.py');
	for (const path of ['/a/$(id)', '/a/`id`', '/a;b', '/a/한글', '/a!b', '/~a', '/a*']) assert.equal(shellWord(path, '$SHELL -l'), `'${path}'`);
	assert.equal(shellWord('C:\\a’; b; ’‘‚‛c.js', 'powershell.exe'), "'C:\\a’’; b; ’’‘‘‚‚‛‛c.js'");
	assert.equal(shellWord('/a/it’s', 'bash'), "'/a/it’s'");
	assert.equal(shellWord('C:\\a.py', '"C:\\Program Files\\Git\\bin\\bash.exe" -l'), "'C:\\a.py'");
});

test('PowerShell goes by itself into a folder with square brackets in its name', () => {
	const goes = ' -NoExit -Command Set-Location -LiteralPath ([Environment]::CurrentDirectory)';
	for (const command of ['powershell.exe -NoLogo', 'pwsh -ExecutionPolicy Bypass -NoProfile', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoLogo']) {
		assert.equal(lineIn('C:\\[2024] notes', command), command + goes);
		assert.equal(lineIn('C:\\a[b', command), command + goes);
		assert.equal(lineIn('C:\\2024 (notes)', command), command);
	}
	for (const command of ['cmd.exe', 'wsl', 'powershell -NoExit -Command ls', 'pwsh -c ls', 'pwsh -File a.ps1', 'pwsh a.ps1', 'pwsh -wd C:\\']) assert.equal(lineIn('C:\\[a]', command), command);
});

test('the line that runs a file', () => {
	const commands = 'py: python3 {file}\njs, .mjs: node\n\nnonsense\nc: cc {file} -o a && ./a';
	assert.equal(runLine(commands, 'PY', "'a.py'"), "python3 'a.py'");
	assert.equal(runLine(commands, 'mjs', "'a.mjs'"), "node 'a.mjs'");
	assert.equal(runLine(commands, 'c', "'a.c'"), "cc 'a.c' -o a && ./a");
	assert.equal(runLine(commands, 'txt', "'a.txt'"), null);
});

test('the frames of the console of Windows', () => {
	assert.deepEqual([...frame(0, new Uint8Array([7, 8]))], [0, 2, 0, 0, 0, 7, 8]);
	assert.deepEqual([...frame(1, sizeBytes(300, 40))], [1, 4, 0, 0, 0, 44, 1, 40, 0]);
});

test('Windows starts in UTF-8, and a language is given only where there is none', () => {
	assert.match(startOf('powershell.exe', 'windows', 80, 24, {}, 'x').env.TERMINAL_COMMAND!, /chcp 65001 >nul & powershell\.exe"$/);
	assert.equal(startOf('bash', 'mac', 80, 24, {}, 'x').env.LC_CTYPE, 'UTF-8');
	assert.equal(startOf('bash', 'mac', 80, 24, { LANG: 'ko_KR.UTF-8' }, 'x').env.LC_CTYPE, undefined);
});
