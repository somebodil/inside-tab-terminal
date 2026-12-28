import { setIcon } from 'obsidian';
import type { WorkspaceLeaf } from 'obsidian';
import { FindBar } from './find-bar';
import type { Session } from './session';

// The part of its tab that a pane may take, in percent.
const LEAST = 10, MOST = 90;

/** What a pane asks of the plugin. */
export interface PaneHost {
	/** The height that the pane is dragged to, in percent. */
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
	readonly el = createDiv({ cls: 'inside-tab-terminal' });
	// Whether one was last in it, and not in the note above.
	hadFocus = true;
	readonly find = new FindBar();
	private readonly closing = new AbortController();
	private readonly host: PaneHost;
	private readonly tabs: Tab[] = [];
	private current: Tab | undefined;
	private readonly strip: HTMLElement;
	private readonly plus: HTMLElement;
	private readonly screens: HTMLElement;
	private readonly resized = new ResizeObserver(() => this.session?.fit());

	constructor(leaf: WorkspaceLeaf, height: number, host: PaneHost) {
		this.leaf = leaf;
		this.host = host;
		this.setHeight(height);
		this.addGrip();
		const bar = this.el.createDiv({ cls: 'inside-tab-terminal-bar' });
		this.strip = bar.createDiv({ cls: 'inside-tab-terminal-tabs' });
		bar.append(this.find.el);
		// The focus stays where it is, until a tab gives it to its terminal.
		this.strip.addEventListener('mousedown', (evt) => evt.preventDefault());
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

	/** Whether one is in it, be it in a terminal or in the field to find words. */
	hasFocus(): boolean {
		return this.el.contains(this.el.ownerDocument.activeElement);
	}

	/** The terminal that is seen. */
	get session(): Session | undefined {
		return this.current?.session;
	}

	get sessions(): Session[] {
		return this.tabs.map(({ session }) => session);
	}

	show(shown: boolean): void {
		this.el.toggleClass('is-hidden', !shown);
	}

	/** Puts it below the view of its tab: another view takes all else out of the tab. */
	attach(): void {
		const parent = this.leaf.view.containerEl.parentElement;
		if (parent && this.el.parentElement !== parent) parent.append(this.el);
	}

	/** One more terminal, which is then the one that is seen. */
	add(session: Session): void {
		let number = 1;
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

	/** Goes to the next terminal or the one before, round and round; false when there is only one. */
	step(by: 1 | -1): boolean {
		const { length } = this.tabs;
		if (length < 2 || !this.current) return false;
		const { session } = this.tabs[(this.tabs.indexOf(this.current) + by + length) % length];
		this.select(session);
		session.focus();
		return true;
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
		this.resized.disconnect();
		for (const session of this.sessions) session.close();
		this.el.remove();
	}

	private addGrip(): void {
		const grip = this.el.createDiv({ cls: 'inside-tab-terminal-grip' });
		grip.addEventListener('pointerdown', (evt) => {
			evt.preventDefault();
			grip.setPointerCapture(evt.pointerId);
		});
		grip.addEventListener('pointermove', (evt) => {
			if (!grip.hasPointerCapture(evt.pointerId)) return;
			const { top, height: whole } = this.el.parentElement!.getBoundingClientRect();
			const height = Math.max(LEAST, Math.min(MOST, 100 - (evt.clientY - top) / whole * 100));
			this.setHeight(height);
			this.host.sized(height);
		});
	}

	private setHeight(height: number): void {
		this.el.setCssProps({ '--inside-tab-terminal-height': `${height}%` });
	}
}
