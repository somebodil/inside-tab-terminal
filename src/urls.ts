// The addresses of the web that programs print, by the text alone. Nothing
// here knows Obsidian, so the tests run with Node.js alone.

export interface PrintedUrl {
	from: number;
	to: number;
	url: string;
}

// Letters that are not English are part of an address after one of its signs,
// as in /wiki/한글, and not right after a word: 「http://localhost:3000에서」.
const PRINTED = /https?:\/\/(?:[\w\-.~:/?#[\]@!$&()*+,;=%]|(?<=[/?#=&+_-]|[^\p{ASCII}])[\p{L}\p{N}\p{M}])+/giu;

/** Without what belongs to the sentence around it: a full stop, or the ) of one that was opened before it. */
function withoutEnd(url: string): string {
	const count = (char: string) => url.split(char).length;
	const spare: Record<string, number> = { ')': count(')') - count('('), ']': count(']') - count('[') };
	let end = url.length;
	for (; end > 0; end--) {
		const last = url[end - 1];
		if (last in spare ? spare[last]-- <= 0 : !/[.,;:!?*]/.test(last)) break;
	}
	return url.slice(0, end);
}

export function urlsIn(printed: string): PrintedUrl[] {
	return [...printed.matchAll(PRINTED)].flatMap((match) => {
		const url = withoutEnd(match[0]);
		return URL.canParse(url) ? [{ from: match.index, to: match.index + url.length, url }] : [];
	});
}
