import assert from 'node:assert/strict';
import test from 'node:test';
import { placesIn } from './places.ts';

test('places that programs print', () => {
	const of = (printed: string) => placesIn(printed).map(({ path, line, column }) => [path, line, column]);
	assert.deepEqual(of('src/a.ts:12:5 - error'), [['src/a.ts', 12, 5]]);
	assert.deepEqual(of('  File "/x/my file.py", line 3, in go'), [['/x/my file.py', 3, 1]]);
	assert.deepEqual(of('main.ts(12,5): error'), [['main.ts', 12, 5]]);
	assert.deepEqual(of('C:\\w\\a.cs:7'), [['C:\\w\\a.cs', 7, 1]]);
	assert.deepEqual(of('./한글.py:2'), [['./한글.py', 2, 1]]);
	assert.deepEqual(of('no place here'), []);
});

test('a long text without a space is no work', () => {
	const start = performance.now();
	for (const part of ['a', 'a.', 'a/', '한', '1:', '-']) placesIn(part.repeat(4000));
	assert.ok(performance.now() - start < 1000, `${performance.now() - start} ms`);
});
