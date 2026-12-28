// The terminals of the plugin: a tab of Obsidian has its own, one or more, and
// they go with it. Those of a closed tab wait for a while, in case it is opened again.
import { Component, FileSystemAdapter, FileView, MarkdownView, Notice, Scope, TFile, normalizePath } from 'obsidian';
import type { App, KeymapContext, WorkspaceLeaf } from 'obsidian';
import { EditorView } from '@codemirror/view';
import { chosenIn, editorIn } from './chosen';
import { canReopen, idOf, isLoading } from './closed';
import { bringsFiles, pathsOf } from './dropped';
import { dropWide } from './fonts';
import { hotkeysOf } from './hotkeys';
import type { PluginCommand } from './hotkeys';
import { isHotkey, isOneOf } from './keys';
import { Pane } from './pane';
import type { PaneHost } from './pane';
import { runLine, shellWord } from './shell';
import { SYSTEM, Session } from './session';
import type { SessionHost } from './session';
import { LONGEST } from './settings';
import type { Settings } from './settings';

/** What the terminals ask of the plugin. */
export interface PanesHost {
	readonly app: App;
	readonly settings: Settings;
	readonly commands: readonly PluginCommand[];
}

// An app of the Mac has a short PATH, in which `bash` is the old one of macOS:
// `$SHELL` is the shell that one logs in with.
export const DEFAULT_SHELLS = { mac: '$SHELL -l', windows: 'powershell.exe -NoLogo', linux: 'bash' };

// The keys that go from tab to tab in Obsidian. On a Mac it has none with PageDown,
// so there they are the shell's: vim goes from tab to tab with them.
const TAB_KEYS = SYSTEM === 'mac' ? 'Ctrl+Tab, Ctrl+Shift+Tab' : 'Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+PageDown, Ctrl+PageUp';

// Where the height is kept.
const HEIGHT = 'inside-tab-terminal-height';

export class Panes extends Component implements SessionHost, PaneHost {
	private readonly host: PanesHost;
	private readonly app: App;
	private readonly base: string;
	private readonly panes = new Map<WorkspaceLeaf, Pane>();
	// The terminals of closed tabs, by what Obsidian knows the tab by, and what ends them in time.
	private readonly kept = new Map<string, { pane: Pane; timer: number }>();
	// The keys while a terminal has the focus.
	private readonly scope: Scope;
	// The tab that Obsidian told last to be the active one.
	private active: WorkspaceLeaf | null = null;
	// Whether the plugin is on.
	private on = false;
	// The part of its tab that a terminal takes when it opens, in percent: the
	// one that was chosen last. It is of this computer and its screen, so it is
	// not among the settings, which may be synced.
	private height: number;

	constructor(host: PanesHost) {
		super();
		this.host = host;
		this.app = host.app;
		const { adapter } = this.app.vault;
		this.base = adapter instanceof FileSystemAdapter ? adapter.getBasePath() : '/';
		this.scope = new Scope(this.app.scope);
		this.scope.register(null, null, (evt, press) => this.pressed(evt, press));
		const height: unknown = this.app.loadLocalStorage(HEIGHT);
		this.height = typeof height === 'number' ? height : 35;
	}

	override onload(): void {
		this.on = true;
		const { workspace } = this.app;
		this.active = workspace.getMostRecentLeaf();
		this.registerEvent(workspace.on('layout-change', () => this.settle()));
		// At once: Obsidian can crash when what is still in a window is taken out after that is gone.
		this.registerEvent(workspace.on('window-close', () => this.sweep()));
		this.registerEvent(workspace.on('active-leaf-change', (leaf) => {
			this.active = leaf;
			const pane = leaf && this.panes.get(leaf);
			if (pane?.shown && pane.hadFocus) pane.session?.focus();
		}));
		this.registerEvent(workspace.on('file-open', () => this.uncover()));
		this.registerEvent(workspace.on('quit', () => this.closeAll()));
		this.registerEvent(workspace.on('css-change', () => {
			for (const session of this.sessions()) session.useTheme();
		}));
		// A font that a plugin or a theme brings comes after its name.
		const { fonts } = activeDocument, loaded = () => this.refresh();
		fonts.addEventListener('loadingdone', loaded);
		this.register(() => fonts.removeEventListener('loadingdone', loaded));
	}

	override onunload(): void {
		this.on = false;
		this.closeAll();
		const pages = new Set([activeDocument]);
		this.app.workspace.iterateAllLeaves((leaf) => { pages.add(leaf.view.containerEl.doc); });
		pages.forEach(dropWide);
	}

	get look(): SessionHost['look'] {
		return this.host.settings;
	}

	get command(): string {
		const { shellMac, shellWindows, shellLinux } = this.host.settings;
		return { mac: shellMac, windows: shellWindows, linux: shellLinux }[SYSTEM].trim() || DEFAULT_SHELLS[SYSTEM];
	}

	/** Shows the terminals of the tab and goes to them, or hides them when one has the focus. */
	async toggle(): Promise<void> {
		const pane = this.focused();
		if (pane) {
			pane.show(false);
			this.focusNote(pane.leaf);
			return;
		}
		const leaf = this.app.workspace.getMostRecentLeaf();
		if (leaf) await this.show(leaf);
	}

	/** One more terminal in the tab. */
	async add(): Promise<void> {
		const leaf = this.app.workspace.getMostRecentLeaf();
		if (leaf) await this.show(leaf, true);
	}

	/** Goes to the field to find words in the terminals of the tab, when they are seen. */
	find(): void {
		const leaf = this.app.workspace.getMostRecentLeaf(), pane = leaf && this.panes.get(leaf);
		if (pane?.shown && pane.session) pane.find.open(pane.session);
	}

	/** Makes the terminals of the tab higher (1) or lower (-1), when they are seen. */
	resize(by: 1 | -1): void {
		const leaf = this.app.workspace.getMostRecentLeaf(), pane = leaf && this.panes.get(leaf);
		if (pane?.shown) pane.resize(by);
	}

	/** Gives the terminals of the tab all of it, and goes to them, or gives them back the height that they had. */
	async maximize(): Promise<void> {
		const leaf = this.focused()?.leaf ?? this.app.workspace.getMostRecentLeaf();
		if (!leaf) return;
		const pane = this.panes.get(leaf);
		if (pane?.shown && (pane.maximized || pane.hasFocus())) {
			pane.maximize(!pane.maximized);
			return;
		}
		await this.show(leaf);
		this.panes.get(leaf)?.maximize(true);
	}

	more(pane: Pane): void {
		void this.show(pane.leaf, true);
	}

	sized(height: number): void {
		this.height = height;
		this.app.saveLocalStorage(HEIGHT, height);
	}

	/** Runs the file of a tab in its terminal; false when the settings have no command for its extension. */
	async runFile(leaf: WorkspaceLeaf, file: TFile): Promise<boolean> {
		const path = this.system(`${this.base}/${file.path}`);
		const line = runLine(this.host.settings.runCommands, file.extension || file.name, shellWord(path, this.command));
		if (line === null) return false;
		await this.run(await this.show(leaf), line);
		return true;
	}

	/** Runs what is selected in a tab, or the line that the cursor is in, in its terminal; one stays where one is. */
	async runChosen(leaf: WorkspaceLeaf): Promise<void> {
		const text = chosenIn(leaf.view).replace(/^\s*\n|\s+$/g, '');
		if (!text) {
			new Notice('Nothing to run: select text, or put the cursor in a line that has some.');
			return;
		}
		const shown = this.panes.get(leaf)?.shown;
		const session = await this.show(leaf, false, false);
		// A terminal that opens takes the lower part of the note.
		const editor = shown ? null : editorIn(leaf.view);
		editor?.dispatch({ effects: EditorView.scrollIntoView(editor.state.selection.main) });
		await this.run(session, text);
	}

	private async run(session: Session | null, text: string): Promise<void> {
		if (!session) return;
		if (!await session.run(text)) new Notice('A program has the whole screen of the terminal, so nothing was run.');
		// There, Enter is for the one who sees it.
		else if (session.fullScreen()) session.focus();
	}

	/** Takes over changed settings. */
	refresh(): void {
		for (const session of this.sessions()) void session.useFont();
	}

	done(session: Session): void {
		const pane = this.of(session);
		if (!pane) return;
		const focused = pane.session === session && pane.hasFocus();
		if (pane.sessions.length > 1) {
			pane.remove(session);
			if (focused) pane.session?.focus();
			return;
		}
		const closed = !this.panes.has(pane.leaf);
		this.close(pane);
		if (closed) return;
		if (pane.leaf.view.getViewType() === 'empty') pane.leaf.detach();
		else if (focused) this.focusNote(pane.leaf);
	}

	opener(session: Session, path: string, folder: string, line: number, column: number): (() => void) | null {
		const base = this.plain(this.base), printed = this.plain(path);
		const absolute = /^(?:\/|[A-Za-z]:\/)/.test(printed);
		// Within the folder that the shell is in, or the one it started from.
		for (const candidate of absolute ? [printed] : [`${this.plain(folder)}/${printed}`, `${base}/${printed}`]) {
			const full = withoutDots(candidate);
			if (!full.toLowerCase().startsWith(`${base.toLowerCase()}/`)) continue;
			const file = this.app.vault.getAbstractFileByPath(normalizePath(full.slice(base.length + 1)));
			if (file instanceof TFile) return () => void this.open(session, file, line - 1, Math.max(0, column - 1));
		}
		return null;
	}

	takes(evt: DragEvent): boolean {
		return bringsFiles(this.app, evt);
	}

	/** Writes the paths of files that are dropped on a terminal into it, each as one word. */
	dropped(session: Session, evt: DragEvent): void {
		const { inside, outside } = pathsOf(this.app, evt);
		const paths = [...inside.map((path) => this.system(`${this.base}/${path}`)), ...outside];
		// A sign that controls a terminal would be a key that is pressed.
		if (paths.length === 0 || paths.some((path) => /\p{Cc}/u.test(path))) {
			new Notice(paths.length === 0 ? 'What was dropped is no file of this computer.' : 'The name of a file that was dropped has a sign that a terminal cannot take.');
			return;
		}
		session.paste(`${paths.map((path) => shellWord(path, this.command)).join(' ')} `);
		const pane = this.of(session);
		if (pane) this.app.workspace.setActiveLeaf(pane.leaf, { focus: false });
		session.focus();
	}

	/** Opens a file above the terminal that named it, at a line and a column from 0. */
	private async open(session: Session, file: TFile, line: number, column: number): Promise<void> {
		const pane = this.of(session);
		if (!pane) return;
		pane.hadFocus = false;
		// Before the place is scrolled to, in the room that the note has then.
		pane.maximize(false);
		await pane.leaf.openFile(file, { active: true, eState: { line, column } });
		// Obsidian takes a note to the line only.
		if (pane.leaf.view instanceof MarkdownView) pane.leaf.view.editor.setCursor(line, column);
		this.focusNote(pane.leaf);
	}

	/** Shows the terminals of a tab, with one more or at least one, and goes to the one that is seen, or stays. */
	private async show(leaf: WorkspaceLeaf, more = false, goes = true): Promise<Session | null> {
		await leaf.loadIfDeferred();
		// Turned off meanwhile: nothing would end what opens now.
		if (!this.on) return null;
		const pane = this.panes.get(leaf) ?? this.make(leaf);
		pane.show(true);
		// One who stays in the note sees it.
		if (!goes) pane.maximize(false);
		if (more || !pane.session) pane.add(new Session(this, this.folder(leaf)));
		const session = pane.session!;
		await session.open();
		// Turned off while the wide letters were on their way.
		if (!this.on) dropWide(session.el.doc);
		session.fit();
		if (goes) session.focus();
		else if (!pane.hasFocus()) pane.hadFocus = false;
		return session;
	}

	private make(leaf: WorkspaceLeaf): Pane {
		const pane = new Pane(leaf, this.height, this);
		this.panes.set(leaf, pane);
		pane.attach();
		const { keymap } = this.app;
		pane.el.addEventListener('focusin', () => {
			pane.hadFocus = true;
			keymap.popScope(this.scope);
			keymap.pushScope(this.scope);
		});
		pane.el.addEventListener('focusout', () => keymap.popScope(this.scope));
		// The tab, whatever it shows. Obsidian gives the focus to the note of a
		// tab that one comes to, before it tells that the tab is the active one.
		pane.el.parentElement?.addEventListener('focusin', (evt) => {
			if (this.active !== leaf || pane.el.contains(evt.targetNode)) return;
			pane.hadFocus = false;
			// Nobody types into what is covered.
			if (pane.shown) pane.maximize(false);
		}, { signal: pane.closed });
		return pane;
	}

	/** What a key does in a terminal: false when it is done, true for the shell, and nothing for Obsidian. */
	private pressed(evt: KeyboardEvent, press: KeymapContext): boolean | undefined {
		const pane = this.focused();
		if (!pane?.session) return undefined;
		const { newKeys, closeKeys, findKeys, nextKeys, previousKeys, higherKeys, lowerKeys, maximizeKeys, toggleKeys } = this.host.settings;
		if (isOneOf(evt, newKeys)) {
			if (!evt.repeat) this.more(pane);
			return false;
		}
		if (isOneOf(evt, maximizeKeys)) {
			if (!evt.repeat) void this.maximize();
			return false;
		}
		if (isOneOf(evt, findKeys)) {
			pane.find.open(pane.session);
			return false;
		}
		// Programs have keys with Ctrl alone: in vim, Ctrl+W goes from window to window.
		if (isOneOf(evt, closeKeys) && (evt.metaKey || evt.shiftKey || !pane.session.fullScreen())) {
			if (!evt.repeat) this.done(pane.session);
			return false;
		}
		for (const [keys, by] of [[higherKeys, 1], [lowerKeys, -1]] as const) {
			if (!isOneOf(evt, keys)) continue;
			pane.resize(by);
			return false;
		}
		for (const [keys, by] of [[nextKeys, 1], [previousKeys, -1]] as const) {
			if (!isOneOf(evt, keys)) continue;
			pane.step(by);
			return false;
		}
		// No shell has keys with Cmd, and those that go from tab to tab are for the
		// tabs of Obsidian, however many terminals there are.
		// What this plugin does by a key of Obsidian's settings, it does here, too.
		const obsidians = isOneOf(evt, toggleKeys)
			|| this.host.commands.some(({ id }) => isHotkey(evt, press.vkey, hotkeysOf(this.app, id), SYSTEM === 'mac'))
			|| (SYSTEM === 'mac' && evt.metaKey)
			|| isOneOf(evt, TAB_KEYS);
		if (!obsidians) return true;
		this.withoutEditor();
		return undefined;
	}

	/** Until this key is done with, the note above is not what is edited: Cmd+B would make a word of it bold. */
	private withoutEditor(): void {
		const { app, app: { workspace } } = this;
		const none = { app, file: workspace.getActiveFile(), hoverPopover: null };
		workspace.activeEditor = none;
		window.setTimeout(() => {
			if (workspace.activeEditor === none) workspace.activeEditor = null;
		});
	}

	/** Puts the terminals back into tabs that show something else by now, and into those that were opened again. */
	private settle(): void {
		const there = this.sweep();
		this.uncover();
		const loading = new Set<string>();
		for (const leaf of there) {
			if (isLoading(leaf)) loading.add(idOf(leaf));
			else this.bringBack(leaf);
		}
		for (const [id, { pane }] of this.kept) if (!loading.has(id) && !canReopen(this.app, id)) this.close(pane);
	}

	/** Takes away the terminals whose tab is gone. Gives the tabs that are there. */
	private sweep(): Set<WorkspaceLeaf> {
		const there = new Set<WorkspaceLeaf>();
		this.app.workspace.iterateAllLeaves((leaf) => { there.add(leaf); });
		for (const pane of this.panes.values()) {
			if (there.has(pane.leaf)) pane.attach();
			else this.keep(pane);
		}
		return there;
	}

	private uncover(): void {
		for (const pane of this.panes.values()) pane.uncover();
	}

	/** Lets the terminals of a closed tab go on out of sight, for as long as the settings say. */
	private keep(pane: Pane): void {
		const id = idOf(pane.leaf), minutes = Math.min(this.host.settings.keepMinutes, LONGEST);
		// What is no number is not above 0 either.
		if (!id || !(minutes > 0)) {
			this.close(pane);
			return;
		}
		this.release(pane);
		pane.leave(this.app.workspace.containerEl.doc);
		this.kept.set(id, { pane, timer: window.setTimeout(() => this.close(pane), minutes * 60000) });
	}

	/** Gives a tab that was opened again the terminals that it had. */
	private bringBack(leaf: WorkspaceLeaf): void {
		const kept = this.kept.get(idOf(leaf));
		if (!kept) return;
		this.release(kept.pane);
		const pane = this.panes.get(leaf) ?? this.make(leaf);
		pane.take(kept.pane);
		// One is in the note, if it is seen: the key that opened the tab opens the one before as well, and in a terminal it may be another.
		pane.hadFocus = pane.shown && pane.maximized;
		if (pane.hadFocus && this.active === leaf) pane.session?.focus();
	}

	private focused(): Pane | undefined {
		return [...this.panes.values()].find((pane) => pane.hasFocus());
	}

	/** Those of the tabs, and of closed ones. */
	private all(): Pane[] {
		return [...this.panes.values(), ...[...this.kept.values()].map(({ pane }) => pane)];
	}

	private of(session: Session): Pane | undefined {
		return this.all().find((pane) => pane.sessions.includes(session));
	}

	private sessions(): Session[] {
		return this.all().flatMap((pane) => pane.sessions);
	}

	private focusNote(leaf: WorkspaceLeaf): void {
		this.app.workspace.setActiveLeaf(leaf, { focus: true });
		// Not every view takes the focus that Obsidian gives it.
		leaf.view.containerEl.querySelector<HTMLElement>('.cm-content')?.focus();
	}

	private close(pane: Pane): void {
		this.release(pane);
		pane.close();
	}

	/** Its tab has it no more, be it open or closed. */
	private release(pane: Pane): void {
		this.panes.delete(pane.leaf);
		for (const [id, kept] of this.kept) {
			if (kept.pane !== pane) continue;
			window.clearTimeout(kept.timer);
			this.kept.delete(id);
		}
		// What is taken out of the page does not always tell that it lost the focus.
		if (!this.focused()) this.app.keymap.popScope(this.scope);
	}

	private closeAll(): void {
		for (const pane of this.all()) this.close(pane);
	}

	private folder({ view }: WorkspaceLeaf): string {
		const file = this.host.settings.folder === 'file' && view instanceof FileView ? view.file : null;
		const folder = file?.parent?.path;
		return this.system(folder && folder !== '/' ? `${this.base}/${folder}` : this.base);
	}

	/** A path as the system writes it. */
	private system(path: string): string {
		return SYSTEM === 'windows' ? path.replace(/\//g, '\\') : path;
	}

	/** A path with /, and a drive as Git Bash writes it (/c/x) as Windows does. */
	private plain(path: string): string {
		if (SYSTEM !== 'windows') return path;
		return path.replace(/\\/g, '/').replace(/^\/([A-Za-z])(?=\/)/, '$1:').replace(/^\/([A-Za-z]:)/, '$1');
	}
}

/** A path without its . and .. */
function withoutDots(path: string): string {
	const parts: string[] = [];
	for (const part of path.split('/')) {
		if (part === '..') parts.pop();
		else if (part !== '.') parts.push(part);
	}
	return parts.join('/');
}
