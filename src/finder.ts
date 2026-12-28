// Finds words in a terminal, marks them, and goes from one to the next. What
// xterm.js has for this takes seconds for one very long line, in which
// Obsidian stands still, and counts to 1000 only.
import type { IDecoration, IDisposable, IMarker, Terminal } from '@xterm/xterm';
import { findIn, lastUpTo } from './find';
import type { Found } from './find';
import { cellsAt, linesOf } from './lines';

/** Colors as #rrggbb: of what is found, and of the one that one is at. */
export interface Marks {
	found: string;
	current: string;
}

// How long new output waits until it is looked through, in milliseconds.
const PAUSE = 300;

export class Finder {
	private readonly terminal: Terminal;
	private readonly marks: () => Marks;
	private readonly told: (at: number, of: number) => void;
	private readonly listening: IDisposable[];
	private words = '';
	private found: Found[] = [];
	private at = -1;
	// The row of the one that one is at, which moves up when old rows go, and its place there.
	private anchor: IMarker | undefined;
	private anchorFrom = 0;
	private drawn: IDecoration[] = [];
	// The first row that was seen when they were drawn.
	private drawnAt = -1;
	private timer = 0;

	/** `told` hears which one it is at, from 1, and how many there are. */
	constructor(terminal: Terminal, marks: () => Marks, told: (at: number, of: number) => void) {
		this.terminal = terminal;
		this.marks = marks;
		this.told = told;
		const changed = () => {
			// While output pours in, now and then: not at its end only.
			if (!this.timer && this.words) this.timer = window.setTimeout(() => this.read(), PAUSE);
		};
		this.listening = [
			terminal.onWriteParsed(changed),
			terminal.onResize(changed),
			terminal.buffer.onBufferChange(changed),
			// Until it is read, the marks go with their rows.
			terminal.onRender(() => { if (!this.timer && this.drawnAt !== terminal.buffer.active.viewportY) this.draw(); }),
		];
	}

	/** Finds other words: from where one is, or from the end of what is seen, to the older ones. */
	look(words: string): void {
		this.words = words;
		this.read();
		this.reveal();
	}

	/** Goes to the one before or after, round and round. */
	step(by: 1 | -1): void {
		if (this.timer) this.read();
		const { length } = this.found;
		if (length === 0) return;
		this.goTo((this.at + by + length) % length);
		this.reveal();
	}

	/** Marks them again, in other colors. */
	draw(): void {
		const { buffer: { active }, rows } = this.terminal;
		this.clear();
		this.drawnAt = active.viewportY;
		const marks = this.marks(), end = active.viewportY + rows;
		// One that starts above may reach into what is seen.
		let first = lastUpTo(this.found, active.viewportY, -1) + 1;
		while (first > 0 && this.found[first - 1].endRow >= active.viewportY) first--;
		for (let i = first; i < this.found.length && this.found[i].row < end; i++) {
			this.mark(this.found[i], i === this.at ? marks.current : marks.found);
		}
	}

	close(): void {
		window.clearTimeout(this.timer);
		for (const listener of this.listening) listener.dispose();
		this.clear();
		this.anchor?.dispose();
	}

	private read(): void {
		window.clearTimeout(this.timer);
		this.timer = 0;
		const { active } = this.terminal.buffer;
		this.found = findIn(linesOf(active), this.words);
		const row = this.anchor && !this.anchor.isDisposed ? this.anchor.line : active.viewportY + this.terminal.rows - 1;
		// The very one that one was at, or else the nearest one up to the end of its row.
		let last = lastUpTo(this.found, row, this.anchorFrom);
		if (this.found[last]?.row !== row || this.found[last].from !== this.anchorFrom) last = lastUpTo(this.found, row, Infinity);
		// With none before, the newest one.
		this.goTo(last < 0 ? this.found.length - 1 : last);
	}

	private goTo(at: number): void {
		this.at = at;
		const place = this.found[at];
		// Without one, the place where one was stays, for when the words are others again.
		if (place) {
			this.anchor?.dispose();
			this.anchor = this.markerAt(place.row);
			this.anchorFrom = place.from;
		}
		this.draw();
		this.told(at + 1, this.found.length);
	}

	/** Scrolls to the one that one is at, when it is not seen. */
	private reveal(): void {
		const place = this.found[this.at], { buffer: { active }, rows } = this.terminal;
		if (place && (place.row < active.viewportY || place.endRow >= active.viewportY + rows)) {
			this.terminal.scrollToLine(Math.max(0, place.row - Math.floor(rows / 2)));
		}
	}

	private mark({ row, from, endRow, to }: Found, color: string): void {
		const { buffer: { active }, cols } = this.terminal;
		for (let y = row; y <= endRow; y++) {
			const line = active.getLine(y), marker = this.markerAt(y);
			if (!line || !marker) return;
			const x = y === row ? cellsAt(line, from)[0] : 0, end = y === endRow ? cellsAt(line, to)[1] : cols;
			const decoration = this.terminal.registerDecoration({ marker, x, width: end - x, backgroundColor: color, layer: 'top' });
			if (decoration) this.drawn.push(decoration);
			else marker.dispose();
		}
	}

	private markerAt(row: number): IMarker | undefined {
		const { active } = this.terminal.buffer;
		return this.terminal.registerMarker(row - active.baseY - active.cursorY);
	}

	private clear(): void {
		for (const decoration of this.drawn) {
			decoration.marker.dispose();
			decoration.dispose();
		}
		this.drawn = [];
	}
}
