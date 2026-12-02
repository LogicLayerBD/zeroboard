<script lang="ts">
	import { tick } from 'svelte';
	import Icon, { type IconName } from '$lib/components/ui/Icon.svelte';
	import { renderMarkdown } from '$lib/markdown';

	type Mode = 'write' | 'preview';

	interface Props {
		value?: string;
		placeholder?: string;
		maxlength?: number;
		rows?: number;
		/** Taller mono box for long descriptions. */
		tall?: boolean;
		autofocus?: boolean;
		disabled?: boolean;
	}

	let {
		value = $bindable(''),
		placeholder = 'Supports **bold**, *italic*, `code`, lists, headings and [links](https://…)',
		maxlength,
		rows = 4,
		tall = false,
		autofocus = false,
		disabled = false
	}: Props = $props();

	let mode = $state<Mode>('write');
	let textareaEl = $state<HTMLTextAreaElement | null>(null);

	const previewHtml = $derived(value.trim() ? renderMarkdown(value) : '');

	type Tool = {
		label: string;
		icon: IconName;
		run: () => void;
	};

	/** Same counting as the API (`chars().count()`): Unicode scalar values. */
	function unicodeLen(text: string): number {
		return [...text].length;
	}

	function truncateUnicode(text: string, max: number): string {
		if (unicodeLen(text) <= max) return text;
		return [...text].slice(0, max).join('');
	}

	function setRange(start: number, end: number) {
		const el = textareaEl;
		if (!el) return;
		const max = el.value.length;
		queueMicrotask(() => {
			el.focus();
			el.setSelectionRange(Math.min(start, max), Math.min(end, max));
		});
	}

	/**
	 * Apply `next` only if it fits under `maxlength`. Never chop the tail of existing
	 * text to make room for a toolbar insert.
	 */
	function commit(next: string, selectStart: number, selectEnd = selectStart): boolean {
		if (maxlength !== undefined && unicodeLen(next) > maxlength) {
			textareaEl?.focus();
			return false;
		}
		value = next;
		setRange(selectStart, selectEnd);
		return true;
	}

	/** Replace the current selection (or insert at the caret). */
	function replaceSelection(next: string, selectStart: number, selectEnd = selectStart) {
		const el = textareaEl;
		if (!el || disabled) return;
		const start = el.selectionStart;
		const end = el.selectionEnd;
		commit(value.slice(0, start) + next + value.slice(end), selectStart, selectEnd);
	}

	/** Typing can still overshoot via paste; trim by Unicode scalars to match the API. */
	function onInput() {
		if (maxlength === undefined || unicodeLen(value) <= maxlength) return;
		const el = textareaEl;
		const caret = el?.selectionStart ?? maxlength;
		value = truncateUnicode(value, maxlength);
		setRange(Math.min(caret, value.length), Math.min(caret, value.length));
	}

	function wrap(before: string, after: string, placeholderText: string) {
		const el = textareaEl;
		if (!el || disabled) return;
		const start = el.selectionStart;
		const end = el.selectionEnd;
		const selected = value.slice(start, end);
		const inner = selected || placeholderText;
		const next = `${before}${inner}${after}`;
		const innerStart = start + before.length;
		replaceSelection(
			next,
			selected ? start + next.length : innerStart,
			selected ? start + next.length : innerStart + inner.length
		);
	}

	function prefixLines(prefix: string) {
		const el = textareaEl;
		if (!el || disabled) return;
		const start = el.selectionStart;
		const end = el.selectionEnd;
		const before = value.slice(0, start);
		const lineStart = before.lastIndexOf('\n') + 1;
		const block = value.slice(lineStart, end);
		const updated = block
			.split('\n')
			.map((line) => {
				if (!line || line.startsWith(prefix)) return line;
				return `${prefix}${line}`;
			})
			.join('\n');
		commit(value.slice(0, lineStart) + updated + value.slice(end), lineStart, lineStart + updated.length);
	}

	function insertLine(text: string) {
		const el = textareaEl;
		if (!el || disabled) return;
		const start = el.selectionStart;
		const needsLeadingNewline = start > 0 && value[start - 1] !== '\n';
		const needsTrailingNewline = start < value.length && value[start] !== '\n';
		const chunk = `${needsLeadingNewline ? '\n' : ''}${text}${needsTrailingNewline ? '\n' : ''}`;
		replaceSelection(chunk, start + chunk.length);
	}

	async function runTool(run: () => void) {
		if (disabled) return;
		const wasPreview = mode === 'preview';
		mode = 'write';
		// The textarea stays mounted (hidden in preview); tick still lets focus settle.
		if (wasPreview) await tick();
		run();
	}

	const tools: Tool[] = [
		{ label: 'Bold', icon: 'bold', run: () => wrap('**', '**', 'bold') },
		{ label: 'Italic', icon: 'italic', run: () => wrap('*', '*', 'italic') },
		{ label: 'Heading', icon: 'heading', run: () => prefixLines('#### ') },
		{ label: 'Bullet list', icon: 'list', run: () => prefixLines('- ') },
		{ label: 'Code', icon: 'code', run: () => wrap('`', '`', 'code') },
		{ label: 'Link', icon: 'link', run: () => wrap('[', '](https://)', 'label') },
		{ label: 'Divider', icon: 'minus', run: () => insertLine('---') }
	];

	function autofocusAction(node: HTMLTextAreaElement) {
		if (autofocus) node.focus();
	}
</script>

<div
	class="overflow-hidden rounded-xl ring-1 ring-inset ring-slate-200 dark:ring-slate-700 {disabled
		? 'opacity-60'
		: ''}"
>
	<div
		class="flex flex-wrap items-center gap-1 border-b border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/50 px-1.5 py-1"
	>
		<div class="flex items-center gap-0.5" role="toolbar" aria-label="Markdown formatting">
			{#each tools as tool (tool.label)}
				<button
					type="button"
					class="icon-btn p-1.5"
					title={tool.label}
					aria-label={tool.label}
					disabled={disabled}
					onclick={() => runTool(tool.run)}
				>
					<Icon name={tool.icon} class="h-3.5 w-3.5" />
				</button>
			{/each}
		</div>
		<div class="ml-auto flex rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5 text-xs font-medium">
			<button
				type="button"
				class="rounded-md px-2.5 py-1 transition {mode === 'write'
					? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
					: 'text-slate-500 dark:text-slate-400'}"
				disabled={disabled}
				onclick={async () => {
					mode = 'write';
					await tick();
					textareaEl?.focus();
				}}>Write</button
			>
			<button
				type="button"
				class="rounded-md px-2.5 py-1 transition {mode === 'preview'
					? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
					: 'text-slate-500 dark:text-slate-400'}"
				disabled={disabled}
				onclick={() => (mode = 'preview')}>Preview</button
			>
		</div>
	</div>

	<!-- Keep the textarea mounted while previewing so toolbar inserts keep a live selection.
	     Cap length in onInput (Unicode scalars) to match the API — not HTML maxlength (UTF-16). -->
	<textarea
		bind:this={textareaEl}
		class="input w-full rounded-none border-0 bg-white dark:bg-slate-950 font-mono text-sm shadow-none ring-0 focus:ring-0 {tall
			? 'h-48'
			: ''} {mode === 'write' ? '' : 'hidden'}"
		{rows}
		{placeholder}
		{disabled}
		bind:value
		oninput={onInput}
		use:autofocusAction
	></textarea>

	{#if mode === 'preview'}
		{#if previewHtml}
			<!-- renderMarkdown escapes all input before formatting. -->
			<div
				class="break-words bg-white dark:bg-slate-950 p-3 text-sm leading-relaxed text-slate-700 dark:text-slate-200 {tall
					? 'min-h-48'
					: 'min-h-[6.5rem]'}"
			>
				{@html previewHtml}
			</div>
		{:else}
			<p
				class="bg-white dark:bg-slate-950 p-3 text-sm text-slate-400 dark:text-slate-500 {tall
					? 'min-h-48'
					: 'min-h-[6.5rem]'}"
			>
				Nothing to preview.
			</p>
		{/if}
	{/if}
</div>
