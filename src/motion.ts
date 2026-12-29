// How fast it gets there: 90 pixels take a fifth of a second.
const PACE = 36;
// The time of the first frame, in seconds: it moves in that one already. And the longest one: after a break it goes on, and does not leap.
const FIRST = 1 / 60, LONGEST = 1 / 20;

/**
 * A length that goes to where it should be frame by frame, as on a spring that does not swing. It can be sent
 * elsewhere on its way and goes on from the speed that it has, so a key that is held moves it evenly.
 */
export class Motion {
	private readonly moved: (at: number) => void;
	private readonly ended: () => void;
	private at = 0;
	private to = 0;
	private speed = 0;
	private win: Window | null = null;
	private frame = 0;

	constructor(moved: (at: number) => void, ended: () => void) {
		this.moved = moved;
		this.ended = ended;
	}

	/** Where it is on its way, and null when it is on none. */
	get now(): number | null {
		return this.win && this.at;
	}

	go(win: Window, from: number, to: number): void {
		this.to = to;
		if (this.win) return;
		this.win = win;
		this.at = from;
		this.speed = 0;
		let last: number | null = null;
		const step = (time: number) => {
			const [at, speed] = sprung(this.at - this.to, this.speed, last === null ? FIRST : Math.min(LONGEST, (time - last) / 1000));
			last = time;
			this.at = this.to + at;
			this.speed = speed;
			if (Math.abs(at) < 0.5 && Math.abs(speed) < PACE) {
				this.stop();
				this.moved(this.to);
				this.ended();
				return;
			}
			this.frame = win.requestAnimationFrame(step);
			this.moved(this.at);
		};
		this.frame = win.requestAnimationFrame(step);
	}

	stop(): void {
		this.win?.cancelAnimationFrame(this.frame);
		this.win = null;
	}
}

/** How far from its place something on a spring is after a time, in seconds, and how fast it is then. */
export function sprung(off: number, speed: number, time: number): [number, number] {
	const pull = speed + PACE * off, left = Math.exp(-PACE * time);
	return [(off + pull * time) * left, (speed - PACE * pull * time) * left];
}

/** Whether nothing should move by itself in a window: one asked the system for that, or nobody sees it. */
export function isCalm(win: Window): boolean {
	return win.document.hidden || win.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
