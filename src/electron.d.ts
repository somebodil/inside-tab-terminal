// The one thing of Electron that the plugin uses.
declare module 'electron' {
	export const webUtils: { getPathForFile(file: File): string };
}
