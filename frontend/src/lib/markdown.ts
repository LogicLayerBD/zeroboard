// Minimal Markdown renderer for card descriptions. All input is HTML-escaped
// before any formatting is applied, so user text can never inject markup; the
// only tags emitted are the fixed ones below, and links are limited to safe schemes.

const SAFE_LINK = /^(https?:\/\/|mailto:)/i;
/** Card descriptions sit under the card title, so Markdown `#`…`######` map to h3…h6. */
const HEADING_TAGS: Record<number, string> = {
	1: '<h3 class="mt-3 mb-1 text-lg font-semibold">',
	2: '<h4 class="mt-3 mb-1 text-base font-semibold">',
	3: '<h5 class="mt-2 mb-1 text-sm font-semibold">',
	4: '<h6 class="mt-2 mb-1 text-sm font-semibold">',
	5: '<h6 class="mt-2 mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">',
	6: '<h6 class="mt-2 mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">'
};
const HEADING_CLOSE: Record<number, string> = {
	1: '</h3>',
	2: '</h4>',
	3: '</h5>',
	4: '</h6>',
	5: '</h6>',
	6: '</h6>'
};
/** CommonMark thematic break: three or more `-`, `*`, or `_` on their own line. */
const HORIZONTAL_RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

/** Inline formatting on already-escaped text. */
function renderInline(escaped: string): string {
	const codeSpans: string[] = [];
	let html = escaped.replace(/`([^`]+)`/g, (_, code: string) => {
		codeSpans.push(`<code class="rounded bg-slate-100 px-1 text-sm dark:bg-slate-800">${code}</code>`);
		return `\u0000${codeSpans.length - 1}\u0000`;
	});
	html = html
		.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label: string, href: string) => {
			// `href` is escaped text; unescape only to test the scheme.
			const raw = href.replace(/&amp;/g, '&');
			if (!SAFE_LINK.test(raw)) return match;
			return `<a href="${href}" target="_blank" rel="noopener noreferrer nofollow" class="text-indigo-600 underline dark:text-indigo-400">${label}</a>`;
		})
		.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
		.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
	return html.replace(/\u0000(\d+)\u0000/g, (_, index: string) => codeSpans[Number(index)] ?? '');
}

/**
 * Strips Markdown syntax for short previews (e.g. on board cards). The result is
 * plain text and must be rendered as text, never as HTML.
 */
export function markdownToPlainText(source: string): string {
	return source
		.replace(/\r\n?/g, '\n')
		.split('\n')
		.filter((line) => !line.trimStart().startsWith('```'))
		.map((line) =>
			line
				.replace(/^\s*#{1,6}\s+/, '')
				.replace(/^\s*([-*_])(?:\s*\1){2,}\s*$/, '')
				.replace(/^\s*(?:[-*]|\d+\.)\s+/, '')
				.replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
				.replace(/`([^`]+)`/g, '$1')
				.replace(/\*\*([^*]+)\*\*/g, '$1')
				.replace(/(^|[^*])\*([^*]+)\*/g, '$1$2')
				.trim()
		)
		.filter((line) => line !== '')
		.join('\n');
}

export function renderMarkdown(source: string): string {
	const lines = escapeHtml(source.replace(/\r\n?/g, '\n')).split('\n');
	const out: string[] = [];
	let paragraph: string[] = [];
	let listTag: 'ul' | 'ol' | null = null;
	let inCode = false;
	let code: string[] = [];

	const flushParagraph = () => {
		if (paragraph.length > 0) {
			out.push(`<p class="my-2">${paragraph.map(renderInline).join('<br>')}</p>`);
			paragraph = [];
		}
	};
	const closeList = () => {
		if (listTag) {
			out.push(`</${listTag}>`);
			listTag = null;
		}
	};
	const openList = (tag: 'ul' | 'ol') => {
		if (listTag === tag) return;
		closeList();
		const style = tag === 'ul' ? 'list-disc' : 'list-decimal';
		out.push(`<${tag} class="my-2 ml-5 ${style}">`);
		listTag = tag;
	};

	for (const line of lines) {
		if (line.trimStart().startsWith('```')) {
			if (inCode) {
				out.push(
					`<pre class="my-2 overflow-x-auto rounded bg-slate-100 p-2 text-sm dark:bg-slate-800"><code>${code.join('\n')}</code></pre>`
				);
				code = [];
				inCode = false;
			} else {
				flushParagraph();
				closeList();
				inCode = true;
			}
			continue;
		}
		if (inCode) {
			code.push(line);
			continue;
		}

		const heading = /^(#{1,6})\s+(.*)$/.exec(line);
		const rule = HORIZONTAL_RULE.exec(line);
		const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
		const numbered = /^\s*\d+\.\s+(.*)$/.exec(line);
		if (heading) {
			flushParagraph();
			closeList();
			const level = heading[1].length;
			out.push(`${HEADING_TAGS[level]}${renderInline(heading[2])}${HEADING_CLOSE[level]}`);
		} else if (rule) {
			flushParagraph();
			closeList();
			out.push('<hr class="my-3 border-slate-200 dark:border-slate-700" />');
		} else if (bullet || numbered) {
			flushParagraph();
			openList(bullet ? 'ul' : 'ol');
			out.push(`<li>${renderInline((bullet ?? numbered)?.[1] ?? '')}</li>`);
		} else if (line.trim() === '') {
			flushParagraph();
			closeList();
		} else {
			closeList();
			paragraph.push(line);
		}
	}
	if (inCode) {
		out.push(
			`<pre class="my-2 overflow-x-auto rounded bg-slate-100 p-2 text-sm dark:bg-slate-800"><code>${code.join('\n')}</code></pre>`
		);
	}
	flushParagraph();
	closeList();
	return out.join('');
}
