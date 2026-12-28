// A font as a data: address, which esbuild.config.mjs makes of it.
declare module '*.woff2' {
	const url: string;
	export default url;
}
