import assert from 'node:assert/strict';
import test from 'node:test';
import { sprung } from './motion.ts';

const run = (off: number, speed: number, frames: number, time: number) => {
	const seen = [off];
	for (let i = 0; i < frames; i++) {
		[off, speed] = sprung(off, speed, time);
		seen.push(off);
	}
	return seen;
};

test('it gets there without going beyond, in some fifth of a second', () => {
	const seen = run(90, 0, 12, 1 / 60);
	assert.ok(seen.every((off, i) => off >= 0 && (i === 0 || off < seen[i - 1])), String(seen));
	assert.ok(seen[1] < 85, 'it moves in the first frame');
	assert.ok(seen.at(-1)! < 1, String(seen));
});

test('it is in the same place at the same time, whatever the frames are', () => {
	const slow = run(500, -200, 6, 1 / 30).at(-1)!, fast = run(500, -200, 24, 1 / 120).at(-1)!;
	assert.ok(Math.abs(slow - fast) < 0.001, `${slow} ${fast}`);
});
