import { EditorView } from '@codemirror/view';
import type { View } from 'obsidian';

/** The editor that a view shows, of Obsidian or of another plugin; of several, the one that one is in, such as a cell of a table. */
export function editorIn(view: View): EditorView | null {
	const all = [...view.containerEl.querySelectorAll<HTMLElement>('.cm-editor')].filter((el) => el.clientHeight > 0);
	const el = all.filter((one) => one.contains(one.ownerDocument.activeElement)).pop() ?? all[0];
	return el ? EditorView.findFromDOM(el) : null;
}

/** What is selected in a view, or else the line that the cursor is in. */
export function chosenIn(view: View): string {
	const editor = editorIn(view);
	if (editor) {
		const { doc, selection: { ranges } } = editor.state;
		const selected = ranges.filter(({ empty }) => !empty).map(({ from, to }) => doc.sliceString(from, to));
		return (selected.length > 0 ? selected : [doc.lineAt(editor.state.selection.main.head).text]).join('\n');
	}
	// A note that is read, or a PDF.
	const selection = view.containerEl.ownerDocument.getSelection();
	return selection && view.containerEl.contains(selection.anchorNode) ? selection.toString() : '';
}
