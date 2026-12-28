// A terminal: the screen of xterm.js and the shell behind it. It lives on while
// it is hidden.
import type { FitAddon } from '@xterm/addon-fit';
import type { ILink, Terminal } from '@xterm/xterm';
import { Platform } from 'obsidian';
import { marksOf, themeOf } from './colors';
import { Finder } from './finder';
import { fontOf, liftOf } from './fonts';
import type { Font } from './fonts';
import { limitNumbers } from './limits';
import { cellsAt, lineAround } from './lines';
import { placesIn } from './places';
import { Shell, TOLD } from './shell';
import type { System } from './shell';
import { keepApart } from './signs';
import { urlsIn } from './urls';

export const SYSTEM: System = Platform.isWin ? 'windows' : Platform.isMacOS ? 'mac' : 'linux';

/** What a terminal asks of the plugin. */
export interface SessionHost {
	readonly look: { fontSize: number; fontFamily: string };
	/** The command line of the shell. */
	readonly command: string;
	/** A way to open a place that a program printed, if there is such a file; the line and the column from 1. */
	opener(session: Session, path: string, folder: string, line: number, column: number): (() => void) | null;
	/** The shell ended by itself and well: it goes. */
	done(session: Session): void;
	/** Whether a drag brings files, whose paths a terminal can take. */
	takes(evt: DragEvent): boolean;
	dropped(session: Session, evt: DragEvent): void;
}

// A link is looked for in so many rows before and after the one that the mouse is on.
const LINK_ROWS = 12;

// How long a shell that starts may take until it asks for a line, and how long
// it says nothing more when it does, in milliseconds.
const START = 5000, QUIET = 400;

export class Session {
	readonly el = createDiv({ cls: 'inside-tab-terminal-screen' });
	private readonly host: SessionHost;
	// Where a shell starts, and where it is by now, when it tells (OSC 7).
	private readonly folder: string;
	private current = '';
	private terminal: Terminal | null = null;
	private fitter: FitAddon | null = null;
	private shell: Shell | null = null;
	private finder: Finder | null = null;
	// When the shell started, and when it showed something last.
	private started = 0;
	private heard = 0;
	private closed = false;
	// How often another font was asked for.
	private turn = 0;
	// The code that the terminal told of its shell.
	private code = 0;
	// The font and the rows that the letters stand right for.
	private lifted = '';

	constructor(host: SessionHost, folder: string) {
		this.host = host;
		this.folder = folder;
		// Before xterm.js, which takes a paste as it is.
		this.el.addEventListener('paste', (evt) => {
			evt.preventDefault();
			evt.stopPropagation();
			this.paste(evt.clipboardData?.getData('text/plain') ?? '');
		}, { capture: true });
		const over = (evt: DragEvent) => {
			if (!host.takes(evt)) return;
			evt.preventDefault();
			evt.stopPropagation();
			evt.dataTransfer!.dropEffect = 'copy';
			this.el.addClass('is-dropped-on');
		};
		this.el.addEventListener('dragenter', over);
		this.el.addEventListener('dragover', over);
		this.el.addEventListener('dragleave', (evt) => {
			if (!this.el.contains(evt.relatedTarget as Node | null)) this.el.removeClass('is-dropped-on');
		});
		this.el.addEventListener('drop', (evt) => {
			this.el.removeClass('is-dropped-on');
			if (!host.takes(evt)) return;
			evt.preventDefault();
			evt.stopPropagation();
			host.dropped(this, evt);
		});
	}

	/** Makes the screen, in an element that is on the page by now, and starts the shell. One that has both goes on. */
	async open(): Promise<void> {
		if (this.terminal) {
			this.moved();
			return;
		}
		// Only when a terminal is opened, as it is most of main.js.
		const [{ Terminal }, { FitAddon }, { UnicodeGraphemesAddon }] = await Promise.all([
			import('@xterm/xterm'), import('@xterm/addon-fit'), import('@xterm/addon-unicode-graphemes'),
		]);
		const font = await this.font();
		if (this.closed || this.terminal || !this.el.isConnected) return;
		const terminal = this.terminal = new Terminal({
			...font,
			theme: themeOf(),
			cursorBlink: true,
			cursorStyle: 'bar',
			cursorWidth: 2,
			cursorInactiveStyle: 'outline',
			// Colors that a program chose for a black screen stay readable on a light one.
			minimumContrastRatio: 4.5,
			scrollback: 10000,
			// What marks places in the text, and the widths of characters, are not settled in xterm.js.
			allowProposedApi: true,
			// The links that a program names itself (OSC 8): their text may say something else.
			linkHandler: {
				activate: (evt, url) => this.follow(evt, () => this.browse(url), true),
				hover: (_evt, url) => this.hint(url),
				leave: () => this.hint(),
			},
			// Shift+drag selects text also in programs that take the mouse; on a Mac it is Option.
			macOptionClickForcesSelection: true,
			...(SYSTEM === 'windows' ? { windowsPty: { backend: 'conpty' as const, buildNumber: 22000 } } : {}),
		});
		this.fitter = new FitAddon();
		terminal.loadAddon(this.fitter);
		// Else an emoji has one cell, and two for the programs that draw around it.
		terminal.loadAddon(new UnicodeGraphemesAddon());
		limitNumbers(terminal);
		terminal.open(this.el);
		terminal.attachCustomKeyEventHandler((evt) => this.takesKey(evt));
		terminal.onData((text) => this.typed(text));
		terminal.onBinary((text) => this.shell?.type(Uint8Array.from(text, (char) => char.charCodeAt(0))));
		terminal.onResize(({ cols, rows }) => this.shell?.resize(cols, rows));
		const screen = this.el.querySelector<HTMLElement>('.xterm-screen')!;
		keepApart(this.el.querySelector<HTMLElement>('.xterm-rows')!, () => {
			const { fontFamily, fontSize } = terminal.options;
			return { cell: parseFloat(screen.style.width) / terminal.cols, font: `${fontFamily} ${fontSize} ${this.el.win.devicePixelRatio}` };
		});
		// On a screen with other dots, a row gets another height in the same room.
		const dots = () => Math.round(parseFloat(screen.style.height) / terminal.rows * this.el.win.devicePixelRatio);
		let before = dots();
		terminal.onRender(() => {
			this.lift();
			const now = dots();
			if (now === before) return;
			before = now;
			this.fit();
		});
		terminal.parser.registerOscHandler(TOLD, (told) => this.told(told));
		terminal.parser.registerOscHandler(7, (url) => {
			const path = /^file:\/\/[^/]*(\/.*)$/.exec(url)?.[1];
			if (path) {
				try { this.current = decodeURIComponent(path); } catch { /* not a path as it should be */ }
			}
			return true;
		});
		// Another window has its own fonts.
		this.el.onWindowMigrated(() => {
			this.moved();
			void this.useFont();
		});
		terminal.registerLinkProvider({ provideLinks: (row, give) => give(this.linksOn(row)) });
		this.fit();
		this.start();
	}

	/** Takes over the font of the settings, if it is another one. */
	async useFont(): Promise<void> {
		if (!this.terminal) return;
		const turn = ++this.turn, font = await this.font();
		// Closed meanwhile, or asked for another one, which may be there sooner.
		if (!this.terminal || turn !== this.turn) return;
		const { options } = this.terminal;
		if (options.fontSize === font.fontSize && options.fontFamily === font.fontFamily && options.lineHeight === font.lineHeight) return;
		this.forget();
		Object.assign(options, font);
		this.fit();
	}

	/** Takes over the colors of the theme of Obsidian, which may bring another font as well. */
	useTheme(): void {
		if (!this.terminal) return;
		this.terminal.options.theme = themeOf();
		this.finder?.draw();
		void this.useFont();
	}

	/** Makes as many columns and rows as there is room for. */
	fit(): void {
		// Hidden, it has no size, and the shell keeps the one it had.
		if (this.el.clientWidth === 0 || this.el.clientHeight === 0) return;
		this.forget();
		this.fitter?.fit();
		// The height of a row is known to a pixel in all of them: out of few rows, one too many can come.
		this.fitter?.fit();
	}

	focus(): void {
		this.terminal?.focus();
	}

	/** Draws when the window that it is in by now does. */
	moved(): void {
		if (!this.terminal) return;
		this.terminal.open(this.el);
		// It draws no more while it waits for the window before, and one that was closed
		// never tells. The API of xterm.js has nothing to end the wait.
		const { _core: core } = this.terminal as { _core?: { _renderService?: { _renderDebouncer?: { _innerRefresh?(): void } } } };
		core?._renderService?._renderDebouncer?._innerRefresh?.();
	}

	/** It goes out of the page. What is taken out does not always tell that it lost the focus. */
	leave(): void {
		if (this.terminal?.element?.hasClass('focus')) this.terminal.textarea?.dispatchEvent(new FocusEvent('blur'));
	}

	/** Whether a program such as vim has the whole screen. */
	fullScreen(): boolean {
		return this.terminal?.buffer.active.type === 'alternate';
	}

	/**
	 * Runs a text in the shell, a new one when it has ended. A program that has
	 * the whole screen gets the text without Enter; false when it does not tell
	 * a text from keys, and would take each letter as one.
	 */
	async run(text: string): Promise<boolean> {
		this.start();
		await this.asks();
		if (!this.terminal) return true;
		const { bracketedPasteMode } = this.terminal.modes, full = this.fullScreen();
		if (full && !bracketedPasteMode) return false;
		// To a shell that takes it for typed, a tab is the key that completes words.
		this.paste(bracketedPasteMode ? text : text.replace(/\t/g, '    '));
		if (!full) this.typed('\r');
		return true;
	}

	/** Takes a text in at once. The signs in it that control a terminal go: one of them would end the text early, and the rest would run. */
	paste(text: string): void {
		this.terminal?.paste(text.replace(/[^\P{Cc}\t\r\n]/gu, ''));
	}

	selected(): string {
		return this.terminal?.getSelection() ?? '';
	}

	/** Starts to find words; `told` hears which one it is at, from 1, and how many there are. */
	find(told: (at: number, of: number) => void): Finder | null {
		this.endFind();
		this.finder = this.terminal && new Finder(this.terminal, marksOf, told);
		return this.finder;
	}

	endFind(): void {
		this.finder?.close();
		this.finder = null;
	}

	close(): void {
		this.closed = true;
		this.endFind();
		this.shell?.end();
		this.shell = null;
		this.terminal?.dispose();
		this.terminal = null;
		this.el.remove();
	}

	/**
	 * Has xterm.js forget what was selected, and is no more: it draws that again
	 * in another size. Its API has nothing for it.
	 */
	private forget(): void {
		if (!this.terminal || this.terminal.hasSelection()) return;
		const { _core: core } = this.terminal as { _core?: { _renderService?: { _renderer?: { value?: { _selectionRenderModel?: { clear?(): void } } } } } };
		core?._renderService?._renderer?.value?._selectionRenderModel?.clear?.();
	}

	/** Has the letters stand so high in the rows that nothing of them is cut off. */
	private lift(): void {
		const { fontFamily = '', fontSize = 0, lineHeight = 0 } = this.terminal!.options;
		const row = parseFloat(this.el.querySelector<HTMLElement>('.xterm-rows > div')!.style.height);
		const now = [fontFamily, fontSize, row, this.el.win.devicePixelRatio].join();
		if (now === this.lifted || !this.el.isShown()) return;
		this.lifted = now;
		this.el.setCssProps({ '--inside-tab-terminal-lift': `${liftOf(this.el, { fontFamily, fontSize, lineHeight }, row)}px` });
	}

	private async font(): Promise<Font> {
		const wanted = () => this.host.look.fontFamily || getComputedStyle(activeDocument.body).getPropertyValue('--font-monospace');
		// A font that is still to load has no widths of its own.
		await activeDocument.fonts.load(`16px ${wanted()}`).catch(() => { /* not a list of fonts */ });
		return fontOf(this.el.doc, wanted(), this.host.look.fontSize);
	}

	private start(): void {
		if (!this.terminal || this.shell) return;
		this.code = 0;
		this.started = this.heard = Date.now();
		this.current = this.folder;
		const shell = this.shell = new Shell(SYSTEM, this.terminal.cols, this.terminal.rows);
		shell.start(this.host.command, this.folder, {
			shown: (bytes) => {
				this.heard = Date.now();
				this.terminal?.write(bytes);
			},
			ended: (code, error) => {
				if (error) this.terminal?.write(`${error}\r\n`);
				// After what it still showed.
				this.terminal?.write('', () => this.over(code ?? (error ? 1 : this.code)));
			},
		});
	}

	/** Waits until a shell that has just started asks for a line: before that, a long one is cut off, and lines are shown twice. */
	private async asks(): Promise<void> {
		while (this.terminal && Date.now() - this.started < START) {
			// A prompt is what it says last, and the cursor stands behind it.
			const prompts = this.terminal.buffer.active.cursorX > 0 && Date.now() - this.heard > QUIET;
			if (this.terminal.modes.bracketedPasteMode || prompts) return;
			await sleep(50);
		}
	}

	private told(told: string): boolean {
		this.code = this.shell?.told(told) ?? this.code;
		return true;
	}

	private over(code: number): void {
		this.shell = null;
		if (this.closed) return;
		if (code === 0) this.host.done(this);
		else this.terminal?.write(`\r\n[${this.host.command}: ended with code ${code}. Press Enter to start it again.]\r\n`);
	}

	private typed(text: string): void {
		if (this.shell) this.shell.type(new TextEncoder().encode(text));
		else if (text === '\r') this.start();
	}

	/** Copy and paste as terminals have them, where Ctrl+C is not only for that: false leaves the key to the page. */
	private takesKey(evt: KeyboardEvent): boolean {
		if (evt.type !== 'keydown' || SYSTEM === 'mac' || !evt.ctrlKey || evt.altKey) return true;
		const terminal = this.terminal!;
		if (evt.code === 'KeyC' && (evt.shiftKey || terminal.hasSelection())) {
			if (terminal.hasSelection()) void navigator.clipboard.writeText(terminal.getSelection());
			terminal.clearSelection();
			evt.preventDefault();
			return false;
		}
		// The page pastes, and the terminal takes what is pasted.
		return evt.code !== 'KeyV';
	}

	/** The links on a row, from 1: addresses of the web, and places in files. Each may go over several rows. */
	private linksOn(y: number): ILink[] {
		const buffer = this.terminal?.buffer.active;
		if (!buffer?.getLine(y - 1)) return [];
		const { row, texts } = lineAround(buffer, y - 1, LINK_ROWS), text = texts.join('');
		const cells = (index: number): [number, number, number] => {
			let at = 0;
			while (index >= texts[at].length) index -= texts[at++].length;
			return [row + at + 1, ...cellsAt(buffer.getLine(row + at)!, index)];
		};
		const link = (from: number, to: number, link: Pick<ILink, 'activate' | 'hover' | 'decorations'>): ILink => {
			const [startRow, start] = cells(from), [endRow, , end] = cells(to - 1);
			return {
				range: { start: { x: start + 1, y: startRow }, end: { x: end, y: endRow } },
				text: text.slice(from, to),
				leave: () => this.hint(),
				...link,
			};
		};
		const urls = urlsIn(text);
		const places = placesIn(text).filter(({ from, to }) => !urls.some((url) => from < url.to && url.from < to));
		return [
			...urls.map(({ from, to, url }) => link(from, to, {
				activate: (evt) => this.follow(evt, () => this.browse(url), true),
				hover: () => this.hint(url),
				decorations: { underline: true, pointerCursor: false },
			})),
			...places.flatMap(({ from, to, path, line, column }) => {
				const open = this.host.opener(this, path, this.current, line, column);
				return open ? [link(from, to, { activate: (evt) => this.follow(evt, open, false) })] : [];
			}),
		];
	}

	/** Follows a link that was clicked, and not one in which text was selected; one that leaves Obsidian only with Cmd or Ctrl. */
	private follow(evt: MouseEvent, go: () => void, held: boolean): void {
		if (evt.button !== 0 || this.terminal?.hasSelection()) return;
		if (!held || (SYSTEM === 'mac' ? evt.metaKey : evt.ctrlKey)) go();
	}

	private browse(url: string): void {
		window.open(url);
	}

	/** Says where a link goes while the mouse is on it. */
	private hint(url?: string): void {
		if (url) this.el.title = `${url}\n${SYSTEM === 'mac' ? 'Cmd' : 'Ctrl'}+click to open`;
		else this.el.removeAttribute('title');
	}
}
