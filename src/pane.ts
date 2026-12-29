import { FileView, setIcon } from 'obsidian';
import type { TFile, WorkspaceLeaf } from 'obsidian';
import { FindBar } from './find-bar';
import { Motion, isCalm } from './motion';
import type { Session } from './session';

// The part of its tab that a pane may take below what the tab shows, in percent.
const LEAST = 10, MOST = 90;
// And the least in pixels: a row or two are always seen.
const LOWEST = 110;
// By how much a key makes it higher or lower.
const STEP = 10;

/** What a pane asks of the plugin. */
export interface PaneHost {
	/** The height that the pane was given, in percent. */
	sized(height: number): void;
	/** One more terminal is asked for. */
	more(pane: Pane): void;
	/** A terminal is to be closed. */
	done(session: Session): void;
}

interface Tab {
	readonly session: Session;
	readonly number: number;
	readonly el: HTMLElement;
}

/** The terminals of a tab of Obsidian, in tabs of their own: below what that tab shows, whatever it is by now. */
export class Pane {
	readonly leaf: WorkspaceLeaf;
	// It comes when it is shown.
	readonly el = createDiv({ cls: 'inside-tab-terminal is-hidden' });
	// Whether one was last in it, and not in the note above.
	hadFocus = true;
	readonly find = new FindBar();
	private readonly closing = new AbortController();
	private readonly host: PaneHost;
	private readonly tabs: Tab[] = [];
	private current: Tab | undefined;
	private height = 0;
	// What it covers while it has all of the tab.
	private covered: TFile | string | null = null;
	private readonly strip: HTMLElement;
	private readonly plus: HTMLElement;
	private readonly screens: HTMLElement;
	private readonly resized = new ResizeObserver(() => { if (!this.way) this.session?.fit(); });
	// The row with the path above what its tab shows, and what tells when that or the tab gets another size.
	private header: HTMLElement | null = null;
	private readonly around = new ResizeObserver(() => { this.el.win.requestAnimationFrame(() => this.keepHeader()); });
	// How it moves, while it does: into its tab and out of it, or to another height.
	private way: 'slide' | 'size' | null = null;
	private readonly motion = new Motion((height) => this.draw(height), () => this.land());
	// While it moves: the height of its tab, and of what is above its screens.
	private whole = 0;
	private bar = 0;

	constructor(leaf: WorkspaceLeaf, height: number, host: PaneHost) {
		this.leaf = leaf;
		this.host = host;
		this.el.setCssProps({ '--inside-tab-terminal-lowest': `${LOWEST}px` });
		this.setHeight(height);
		this.dragBy(this.el.createDiv({ cls: 'inside-tab-terminal-grip' }));
		const bar = this.el.createDiv({ cls: 'inside-tab-terminal-bar' });
		this.strip = bar.createDiv({ cls: 'inside-tab-terminal-tabs' });
		bar.append(this.find.el);
		// The line is thin: the room beside the tabs is one to drag by as well. A press on a tab leaves the focus where it is, until the tab gives it to its terminal.
		this.dragBy(this.strip);
		this.plus = this.strip.createDiv({ cls: 'clickable-icon', attr: { 'aria-label': 'New terminal' } });
		setIcon(this.plus, 'plus');
		this.plus.addEventListener('click', () => host.more(this));
		this.screens = this.el.createDiv({ cls: 'inside-tab-terminal-screens' });
		this.resized.observe(this.screens);
	}

	get shown(): boolean {
		return !this.el.hasClass('is-hidden');
	}

	/** Tells when the pane is closed, for what listens outside of it. */
	get closed(): AbortSignal {
		return this.closing.signal;
	}

	/** Whether it has all of its tab, over what that shows. */
	get maximized(): boolean {
		return this.el.hasClass('is-maximized');
	}

	/** Gives it all of its tab, or the height that it had: at once, or by and by. */
	maximize(maximized: boolean, smooth = false): void {
		this.covered = this.showing;
		if (maximized !== this.maximized) this.change('size', smooth, () => this.el.toggleClass('is-maximized', maximized));
	}

	/** Lets what the tab shows be seen when that is something else than what was covered. */
	uncover(): void {
		const { showing } = this;
		if (this.maximized && showing && showing !== this.covered) this.maximize(false);
	}

	/** The file that its tab shows, or the kind of a view without one; null when it is empty or still loads. */
	private get showing(): TFile | string | null {
		const { view } = this.leaf;
		if (view instanceof FileView) return view.file;
		return view.getViewType() === 'empty' ? null : view.getViewType();
	}

	/** Whether one is in it, be it in a terminal or in the field to find words. Each window has a place of its own that one was last in. */
	hasFocus(): boolean {
		return this.el.doc === activeDocument && this.el.contains(activeDocument.activeElement);
	}

	/** The terminal that is seen. */
	get session(): Session | undefined {
		return this.current?.session;
	}

	get sessions(): Session[] {
		return this.tabs.map(({ session }) => session);
	}

	show(shown: boolean, smooth = false): void {
		if (shown !== this.shown) this.change('slide', smooth, () => this.el.toggleClass('is-hidden', !shown));
	}

	/** Puts it below the view of its tab: another view takes all else out of the tab. */
	attach(): void {
		const { containerEl } = this.leaf.view, parent = containerEl.parentElement;
		if (!parent) return;
		if (this.el.parentElement !== parent) parent.append(this.el);
		const header = containerEl.querySelector<HTMLElement>(':scope > .view-header');
		if (header === this.header) return;
		this.leaveHeader();
		this.header = header;
		if (!header) return;
		this.keepHeader();
		this.around.observe(parent);
		this.around.observe(header);
	}

	/**
	 * Has the header stay as high as it is without a terminal. In Obsidian it gives way to what is below it, and the more
	 * the less room there is: with every height of the terminal, the note would move by a part of a pixel or more.
	 */
	keepHeader(): void {
		const { header } = this, view = header?.parentElement, tab = view?.parentElement;
		if (!header || !view || !tab) return;
		// It is measured in a copy that has the tab for itself. If the terminal made room for that, a note at its end would lose its place.
		const alone = view.cloneNode(false) as HTMLElement, copy = header.cloneNode(true) as HTMLElement;
		alone.addClass('inside-tab-terminal-alone');
		alone.append(...[...view.children].map((el) => el === header ? copy : el.cloneNode(false)));
		tab.append(alone);
		const { height } = copy.getBoundingClientRect();
		alone.remove();
		// In a tab that is not seen, or where Obsidian is set to show none, it has no height.
		if (height > 0) header.setCssProps({ '--inside-tab-terminal-header': `${height}px` });
	}

	private leaveHeader(): void {
		this.around.disconnect();
		this.header?.style.removeProperty('--inside-tab-terminal-header');
		this.header = null;
	}

	/** Takes it out of the page, as its tab is closed. The window of the tab may be closed as well, so it goes into that of another page. */
	leave(page: Document): void {
		this.land();
		this.leaveHeader();
		for (const session of this.sessions) session.leave();
		this.el.remove();
		this.find.close();
		page.adoptNode(this.el);
		for (const session of this.sessions) session.moved();
	}

	/** Takes over the terminals of a pane that left, as they were, beside those that it has itself by now. */
	take(from: Pane): void {
		if (this.tabs.length === 0) {
			this.show(from.shown);
			this.el.toggleClass('is-sized', from.el.hasClass('is-sized'));
			this.setHeight(from.height);
			this.el.toggleClass('is-maximized', from.maximized);
			this.covered = from.covered;
		}
		const seen = from.session;
		for (const { session, number } of from.tabs.splice(0)) {
			this.add(session, number);
			// One whose tab was closed before it had a screen.
			void session.open();
		}
		if (seen) this.select(seen);
		from.close();
	}

	/** One more terminal, which is then the one that is seen; with the number that it had, if that is free. */
	add(session: Session, number = 1): void {
		while (this.tabs.some((tab) => tab.number === number)) number++;
		const el = createDiv({ cls: 'inside-tab-terminal-tab' });
		el.createSpan({ text: `Terminal ${number}` });
		const close = el.createDiv({ cls: 'clickable-icon', attr: { 'aria-label': 'Close' } });
		setIcon(close, 'x');
		close.addEventListener('click', (evt) => {
			evt.stopPropagation();
			this.host.done(session);
		});
		el.addEventListener('click', () => {
			this.select(session);
			session.focus();
		});
		// The middle button closes a tab, as it does one of Obsidian.
		el.addEventListener('auxclick', (evt) => { if (evt.button === 1) this.host.done(session); });
		this.plus.before(el);
		this.screens.append(session.el);
		this.tabs.push({ session, number, el });
		this.select(session);
	}

	select(session: Session): void {
		this.land();
		this.current = this.tabs.find((tab) => tab.session === session);
		for (const tab of this.tabs) {
			tab.el.toggleClass('is-active', tab === this.current);
			tab.session.el.toggleClass('is-hidden', tab !== this.current);
		}
		this.current?.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		// It may have been hidden while the pane got another size.
		session.fit();
		this.find.use(session);
	}

	/** Goes to the next terminal or the one before, round and round. */
	step(by: 1 | -1): void {
		const { length } = this.tabs;
		if (length < 2 || !this.current) return;
		const { session } = this.tabs[(this.tabs.indexOf(this.current) + by + length) % length];
		this.select(session);
		session.focus();
	}

	/** Ends one of several terminals; when it was the one that is seen, that is the one beside it then. */
	remove(session: Session): void {
		const at = this.tabs.findIndex((tab) => tab.session === session);
		const [tab] = this.tabs.splice(at, 1);
		tab.el.remove();
		session.close();
		if (tab === this.current) this.select(this.tabs[Math.min(at, this.tabs.length - 1)].session);
	}

	close(): void {
		this.closing.abort();
		this.leaveHeader();
		this.motion.stop();
		this.resized.disconnect();
		for (const session of this.sessions) session.close();
		this.el.remove();
	}

	/** Makes it higher (1) or lower (-1) by a step. */
	resize(by: 1 | -1): void {
		const part = this.goal / this.tabHeight * 100;
		this.change('size', true, () => this.give(part + by * STEP));
		this.host.sized(this.height);
	}

	/** Makes an element one to drag the pane higher and lower by. What is in it, such as a tab, is not. */
	private dragBy(el: HTMLElement): void {
		// Where the drag began, the height that the pane had there, and what it was given before.
		let from = 0, height = 0, before = 0;
		// No text is selected or dragged along, and the focus stays where it is.
		el.addEventListener('mousedown', (evt) => evt.preventDefault());
		el.addEventListener('pointerdown', (evt) => {
			if (evt.target !== el || evt.button !== 0) return;
			el.setPointerCapture(evt.pointerId);
			from = evt.clientY;
			height = this.now;
			before = this.height;
			this.el.addClass('is-dragged');
		});
		el.addEventListener('pointermove', (evt) => {
			if (!el.hasPointerCapture(evt.pointerId) || (evt.clientY === from && !this.way)) return;
			this.begin('size', height);
			this.motion.stop();
			this.give((height + from - evt.clientY) / this.whole * 100);
			this.el.toggleClass('is-over', this.hasAll);
			this.draw(this.goal);
		});
		// However it ends: let go, or taken over by the system.
		el.addEventListener('lostpointercapture', () => {
			this.el.removeClass('is-dragged');
			this.land();
			if (this.height !== before) this.host.sized(this.height);
		});
	}

	/** The height of its tab. */
	private get tabHeight(): number {
		return this.el.parentElement?.getBoundingClientRect().height ?? 0;
	}

	/** The height that it has now, also on its way. */
	private get now(): number {
		return this.motion.now ?? this.el.getBoundingClientRect().height;
	}

	/** Whether it has all of its tab, by itself or as there is nothing else in it. */
	private get hasAll(): boolean {
		return this.maximized || (this.leaf.view.getViewType() === 'empty' && !this.el.hasClass('is-sized'));
	}

	/** The height that it is to have. */
	private get goal(): number {
		const whole = this.whole || this.tabHeight;
		if (!this.shown) return 0;
		return this.hasAll ? whole : Math.max(LOWEST, whole * this.height / 100);
	}

	/** Changes what height it is to have, and goes there: at once, or by and by. */
	private change(way: 'slide' | 'size', smooth: boolean, change: () => void): void {
		const from = this.now, had = this.hasAll;
		if (!smooth || !this.el.isConnected || isCalm(this.el.win)) {
			this.land();
			change();
			// What is in it is as before while it only slides.
			if (way === 'size') this.session?.fit();
			return;
		}
		if (this.way !== way) this.land();
		change();
		// Over what the tab shows, which gets another height only once by that, and not in every frame.
		const over = way === 'slide' || had || this.hasAll;
		if (Math.abs(this.goal - from) < 1 && !this.way) return;
		this.begin(way, from);
		if (over) this.el.addClass('is-over');
		this.draw(from);
		this.motion.go(this.el.win, from, this.goal);
	}

	/** From now on it moves, and has the height that `draw` gives it. */
	private begin(way: 'slide' | 'size', from: number): void {
		if (this.way) return;
		this.way = way;
		this.whole = this.tabHeight;
		this.el.addClass('is-moving');
		this.bar = this.el.clientTop + this.screens.offsetTop;
		if (way === 'slide') this.session?.hold(Math.max(from, this.goal) - this.bar);
		else this.session?.grow(this.whole - this.bar, from - this.bar);
	}

	private draw(height: number): void {
		// Whole dots of the screen: between them the text would be blurred.
		const dots = this.el.win.devicePixelRatio, drawn = Math.round(height * dots) / dots;
		this.el.setCssProps({ '--inside-tab-terminal-height': `${drawn}px` });
		if (this.way === 'size') this.session?.place(drawn - this.bar);
	}

	/** It is where it should be, however far it was. */
	private land(): void {
		if (!this.way) return;
		this.motion.stop();
		this.way = null;
		this.whole = 0;
		this.el.removeClasses(['is-moving', 'is-over']);
		this.setHeight(this.height);
		this.session?.settle();
	}

	/** Gives it a height that one chose. In a tab without a file it has all of the tab until then, and again above the highest one. */
	private give(height: number): void {
		// Out of all of the tab it only gets lower.
		if (this.hasAll && height > MOST) return;
		this.el.removeClass('is-maximized');
		this.el.toggleClass('is-sized', height <= MOST);
		this.height = Math.max(LEAST, Math.min(MOST, height));
		if (!this.way) this.setHeight(this.height);
	}

	private setHeight(height: number): void {
		this.height = height;
		this.el.setCssProps({ '--inside-tab-terminal-height': `${height}%` });
	}
}
