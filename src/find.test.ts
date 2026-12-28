import assert from 'node:assert/strict';
import test from 'node:test';
import { findIn, lastUpTo } from './find.ts';

const at = (lines: { row: number; texts: string[] }[], words: string) => findIn(lines, words).map(({ row, from, endRow, to }) => [row, from, endRow, to]);

test('words are found small and capital, and as they are', () => {
	const lines = [{ row: 0, texts: ['Error: a.b (x)'] }, { row: 1, texts: ['error error'] }];
	assert.deepEqual(at(lines, 'error'), [[0, 0, 0, 4], [1, 0, 1, 4], [1, 6, 1, 10]]);
	assert.deepEqual(at(lines, 'a.b (x)'), [[0, 7, 0, 13]]);
	assert.deepEqual(at(lines, '.*'), []);
	assert.deepEqual(at(lines, ''), []);
	assert.deepEqual(at([{ row: 0, texts: ['[\\]^$'] }], '\\]^$'), [[0, 1, 0, 4]]);
});

test('words that go on in the next row are found', () => {
	const lines = [{ row: 5, texts: ['abcde', 'fghij', '', 'klm'] }];
	assert.deepEqual(at(lines, 'ef'), [[5, 4, 6, 0]]);
	assert.deepEqual(at(lines, 'defghijk'), [[5, 3, 8, 0]]);
	assert.deepEqual(at(lines, 'm'), [[8, 2, 8, 2]]);
});

test('Korean and accents are found put together and taken apart', () => {
	const lines = ['한글 é.md', '한글 é.md'.normalize('NFD')].map((text, row) => ({ row, texts: [text] }));
	for (const words of ['한글', '한글'.normalize('NFD'), 'é', 'É']) assert.deepEqual(findIn(lines, words).map(({ row }) => row), [0, 1], words);
});

test('the last one up to a place', () => {
	const found = findIn([{ row: 0, texts: ['a a'] }, { row: 3, texts: ['a'] }], 'a');
	assert.equal(lastUpTo(found, 0, 0), 0);
	assert.equal(lastUpTo(found, 0, 1), 0);
	assert.equal(lastUpTo(found, 2, 0), 1);
	assert.equal(lastUpTo(found, 9, Infinity), 2);
	assert.equal(lastUpTo(found, 0, -1), -1);
	assert.equal(lastUpTo([], 0, 0), -1);
});

test('one line of a million characters is no work', () => {
	const texts = Array.from({ length: 10000 }, () => 'var a=1,b=function(c){return c+a};'.repeat(3));
	const start = performance.now();
	assert.equal(findIn([{ row: 0, texts }], 'a').length, 90000);
	assert.equal(findIn([{ row: 0, texts }], 'nowhere').length, 0);
	assert.ok(performance.now() - start < 5000);
});
