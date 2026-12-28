// The tabs that one closed, which Obsidian can open again. Its API does not have
// them: a version that keeps them in another way has none here, and the
// terminals of a tab then end with it.
import type { App, WorkspaceLeaf } from 'obsidian';

/** What Obsidian knows a tab by. One that it opens again has the same as before, and no other tab has it. */
export function idOf(leaf: WorkspaceLeaf): string {
	const { id } = leaf as { id?: unknown };
	return typeof id === 'string' ? id : '';
}

/** Whether a tab still gets what it is to show. Obsidian goes to it when it has that, and tells that the layout changed. */
export function isLoading(leaf: WorkspaceLeaf): boolean {
	return leaf.isDeferred || (leaf as { working?: unknown }).working === true;
}

/** Whether Obsidian can open a closed tab again: it keeps the last ones that showed something. */
export function canReopen(app: App, id: string): boolean {
	const { undoHistory } = app.workspace as { undoHistory?: unknown };
	return Array.isArray(undoHistory) && undoHistory.some((closed: { leafId?: unknown } | null) => closed?.leafId === id);
}
