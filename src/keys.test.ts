import assert from 'node:assert/strict';
import test from 'node:test';
import { hotkeysIn, isHotkey } from './keys.ts';
import type { KeyPress } from './keys.ts';

const press = (key: string, code: string, held: Partial<KeyPress> = {}): KeyPress =>
	({ key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...held });

test('a key that Obsidian has for a command is the same one here', () => {
	const mod = [{ modifiers: ['Mod', 'Shift'], key: 'K' }];
	assert.ok(isHotkey(press('K', 'KeyK', { metaKey: true, shiftKey: true }), 'K', mod, true));
	assert.ok(!isHotkey(press('K', 'KeyK', { metaKey: true, shiftKey: true }), 'K', mod, false));
	assert.ok(isHotkey(press('K', 'KeyK', { ctrlKey: true, shiftKey: true }), 'K', mod, false));
	assert.ok(!isHotkey(press('k', 'KeyK', { ctrlKey: true }), 'K', mod, false));
	assert.ok(isHotkey(press('ㅏ', 'KeyK', { ctrlKey: true, shiftKey: true }), 'K', mod, false));
	assert.ok(isHotkey(press('ㅏ', 'KeyK', { altKey: true }), 'K', [{ modifiers: ['Alt'], key: '', code: 'KeyK' }], false));
	assert.ok(isHotkey(press('F8', 'F8'), 'F8', [{ modifiers: [], key: 'F8' }], false));
	assert.ok(!isHotkey(press('r', 'KeyR', { ctrlKey: true }), 'R', [], false));
});

test('Ctrl and Cmd are two keys on a Mac', () => {
	const own = [{ modifiers: ['Ctrl', 'Shift'], key: 'T' }], meta = [{ modifiers: ['Meta'], key: 'Escape' }];
	assert.ok(isHotkey(press('T', 'KeyT', { ctrlKey: true, shiftKey: true }), 'T', own, true));
	assert.ok(!isHotkey(press('T', 'KeyT', { metaKey: true, shiftKey: true }), 'T', own, true));
	assert.ok([true, false].every((mac) => isHotkey(press('Escape', 'Escape', { metaKey: true }), 'Escape', meta, mac)));
	assert.ok(!isHotkey(press('Escape', 'Escape'), 'Escape', meta, true));
});

test('the key with the quotes is the same one with Shift, which has it type the other', () => {
	const own = [{ modifiers: ['Ctrl', 'Shift'], key: '\'' }];
	assert.ok(isHotkey(press('"', 'Quote', { ctrlKey: true, shiftKey: true }), '\'', own, false));
	assert.ok(!isHotkey(press('\'', 'Quote', { ctrlKey: true }), '\'', own, false));
});

test('while a letter is put together the key is known by its place', () => {
	assert.ok(isHotkey(press('Process', 'KeyT', { ctrlKey: true, shiftKey: true }), 'Key229', [{ modifiers: ['Ctrl', 'Shift'], key: 'T' }], false));
	assert.ok(isHotkey(press('Process', 'Escape', { metaKey: true }), 'Key229', [{ modifiers: ['Meta'], key: 'Escape' }], false));
});

test('the keys that the settings had until 0.8', () => {
	assert.deepEqual(hotkeysIn(' ctrl+Shift+"  , F12, Cmd+up,'), [
		{ modifiers: ['Ctrl', 'Shift'], key: '\'' }, { modifiers: [], key: 'F12' }, { modifiers: ['Meta'], key: 'ArrowUp' },
	]);
	assert.deepEqual(hotkeysIn('Ctrl+w'), [{ modifiers: ['Ctrl'], key: 'W' }]);
	assert.deepEqual(hotkeysIn(''), []);
});
