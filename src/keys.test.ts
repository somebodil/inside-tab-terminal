import assert from 'node:assert/strict';
import test from 'node:test';
import { isHotkey, isOneOf } from './keys.ts';
import type { KeyPress } from './keys.ts';

const press = (key: string, code: string, held: Partial<KeyPress> = {}): KeyPress =>
	({ key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...held });

test('a key press is one of a list, with these modifiers and no others', () => {
	const keys = 'F12, Alt+F12, Ctrl+Shift+T';
	assert.ok(isOneOf(press('F12', 'F12'), keys));
	assert.ok(isOneOf(press('F12', 'F12', { altKey: true }), keys));
	assert.ok(!isOneOf(press('F12', 'F12', { ctrlKey: true }), keys));
	assert.ok(isOneOf(press('T', 'KeyT', { ctrlKey: true, shiftKey: true }), keys));
	assert.ok(!isOneOf(press('t', 'KeyT', { ctrlKey: true }), keys));
	assert.ok(!isOneOf(press('t', 'KeyT'), keys));
});

test('a key is the same one with Korean input, and however it is written', () => {
	assert.ok(isOneOf(press('ㅈ', 'KeyW', { ctrlKey: true }), 'Ctrl+W'));
	assert.ok(isOneOf(press('ㅉ', 'KeyW', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+W'));
	assert.ok(isOneOf(press('w', 'KeyW', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+W'));
	assert.ok(isOneOf(press('t', 'KeyT', { metaKey: true }), 'command + t'.replaceAll(' ', '')));
	assert.ok(isOneOf(press('T', 'KeyT', { ctrlKey: true, shiftKey: true }), ' shift+control+t '));
	assert.ok(isOneOf(press('}', 'BracketRight', { metaKey: true, shiftKey: true }), 'Cmd+Shift+]'));
});

test('the key with the quotes is written with either of them', () => {
	for (const keys of ['Ctrl+Shift+\'', 'Ctrl+Shift+"']) {
		assert.ok(isOneOf(press('"', 'Quote', { ctrlKey: true, shiftKey: true }), keys));
		assert.ok(isOneOf(press('\'', 'Quote', { ctrlKey: true, shiftKey: true }), keys));
		assert.ok(isOneOf(press('Ä', 'Quote', { ctrlKey: true, shiftKey: true }), keys));
		assert.ok(!isOneOf(press('\'', 'Quote', { ctrlKey: true }), keys));
	}
});

test('an arrow is written as it is printed on its key', () => {
	assert.ok(isOneOf(press('ArrowUp', 'ArrowUp', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+Up'));
	assert.ok(!isOneOf(press('ArrowDown', 'ArrowDown', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+Up'));
});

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

test('no keys are no key', () => {
	assert.ok(!isOneOf(press('w', 'KeyW', { ctrlKey: true }), ''));
	assert.ok(!isOneOf(press('Control', 'ControlLeft', { ctrlKey: true }), ''));
});
