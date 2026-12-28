import assert from 'node:assert/strict';
import test from 'node:test';
import { urlsIn } from './urls.ts';

const of = (printed: string) => urlsIn(printed).map(({ url, from, to }) => {
	assert.equal(printed.slice(from, to), url);
	return url;
});

test('addresses that programs print', () => {
	assert.deepEqual(of('➜ Local: http://localhost:5173/ and http://127.0.0.1:80'), ['http://localhost:5173/', 'http://127.0.0.1:80']);
	assert.deepEqual(of('HTTPS://A.B/C?d=e&f=%20#g'), ['HTTPS://A.B/C?d=e&f=%20#g']);
	assert.deepEqual(of('http://[::1]:3000/x'), ['http://[::1]:3000/x']);
	assert.deepEqual(of('at http://localhost:3000/src/a.ts:12:5'), ['http://localhost:3000/src/a.ts:12:5']);
});

test('without the sentence around them', () => {
	assert.deepEqual(of('see https://a.b/c. Or (https://a.b/d), "https://a.b/e"!'), ['https://a.b/c', 'https://a.b/d', 'https://a.b/e']);
	assert.deepEqual(of('[x](https://a.b/w_(y)) **https://a.b**'), ['https://a.b/w_(y)', 'https://a.b']);
	assert.deepEqual(of("<https://a.b/> 'https://a.b/f'"), ['https://a.b/', 'https://a.b/f']);
	assert.deepEqual(of('http://localhost:3000에서 열림, https://a.b/c를 봄'), ['http://localhost:3000', 'https://a.b/c']);
	assert.deepEqual(of('https://ko.wikipedia.org/wiki/한글 http://한글.kr/x'), ['https://ko.wikipedia.org/wiki/한글', 'http://한글.kr/x']);
});

test('what is no address of the web is no link', () => {
	for (const text of ['http://', 'https://...', 'file:///etc/passwd', 'javascript:alert(1)', 'http://a:99999/', 'http:/a.b', 'http://[1', 'a.b/c']) assert.deepEqual(of(text), [], text);
});

test('a long text without a space is no work', () => {
	const start = performance.now();
	for (const part of ['a', 'http://', 'http://a(', ')', '한', 'https://a.b/)']) urlsIn(`http://${part.repeat(20000)}`);
	assert.ok(performance.now() - start < 1000, `${performance.now() - start} ms`);
});
