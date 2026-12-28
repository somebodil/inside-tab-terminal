import { webUtils } from 'electron';
import type { App, TAbstractFile } from 'obsidian';

/** What Obsidian notes of a drag that starts in it, which it does not document: a file or a folder of its list, or several. */
interface DragManager {
	draggable?: { file?: TAbstractFile; files?: TAbstractFile[] } | null;
}

const inVault = (app: App): TAbstractFile[] => {
	const dragged = (app as App & { dragManager?: DragManager }).dragManager?.draggable;
	return dragged?.files ?? (dragged?.file ? [dragged.file] : []);
};

/** Whether a drag brings files. */
export function bringsFiles(app: App, { dataTransfer }: DragEvent): boolean {
	return inVault(app).length > 0 || dataTransfer?.types.includes('Files') === true;
}

/** The paths of the files that a drag brings: those of the vault within it, and those from elsewhere, if they have one. */
export function pathsOf(app: App, { dataTransfer }: DragEvent): { inside: string[]; outside: string[] } {
	const inside = inVault(app).map(({ path }) => path);
	const outside = inside.length > 0 ? [] : [...dataTransfer?.files ?? []].map((file) => webUtils.getPathForFile(file)).filter(Boolean);
	return { inside, outside };
}
