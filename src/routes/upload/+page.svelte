<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { ACCEPT_ATTR, formatBytes } from '#lib/media.ts';
	import { uploadOne, type UploadItem } from '#lib/upload.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const CONCURRENCY = 2;
	let items = $state<UploadItem[]>([]);
	let dragging = $state(false);
	let running = 0;

	const LABEL: Record<UploadItem['status'], string> = {
		queued: 'Waiting',
		reading: 'Reading tags',
		uploading: 'Uploading',
		checking: 'Checking file',
		done: 'Added',
		duplicate: 'Already added',
		error: 'Failed'
	};

	function add(files: FileList | File[] | null) {
		if (!files) return;
		const max = data.maxUploadMb * 1024 * 1024;
		for (const file of files) {
			const tooBig = file.size > max;
			items.push({
				key: crypto.randomUUID(),
				file,
				title: file.name,
				progress: 0,
				status: tooBig ? 'error' : 'queued',
				message: tooBig ? `Larger than ${data.maxUploadMb} MB` : undefined
			});
		}
		pump();
	}

	function pump() {
		while (running < CONCURRENCY) {
			const next = items.find((i) => i.status === 'queued');
			if (!next) break;
			running++;
			next.status = 'reading';
			const key = next.key;
			uploadOne(next, (patch) => {
				const it = items.find((i) => i.key === key);
				if (it) Object.assign(it, patch);
			}).finally(() => {
				running--;
				if (!items.some((i) => ['queued', 'reading', 'uploading', 'checking'].includes(i.status))) invalidateAll();
				pump();
			});
		}
	}

	function onDrop(e: DragEvent) {
		e.preventDefault();
		dragging = false;
		add(e.dataTransfer?.files ?? null);
	}

	const doneCount = $derived(items.filter((i) => i.status === 'done').length);
</script>

<svelte:head><title>Upload · VaultEar</title></svelte:head>

<div class="title-row">
	<h1>Upload</h1>
	{#if data.canImport}<a class="btn small" href="/import"><Icon name="download" size={18} />Import from a link</a>{/if}
</div>
<p class="muted">
	MP3, M4A/AAC, FLAC, Ogg/Opus, WAV or WebM, up to {data.maxUploadMb} MB each.
	{#if data.quotaBytes !== null}
		Using {formatBytes(data.usedBytes)} of {formatBytes(data.quotaBytes)}.
	{/if}
</p>

<label
	class="drop"
	class:dragging
	ondragover={(e) => {
		e.preventDefault();
		dragging = true;
	}}
	ondragleave={() => (dragging = false)}
	ondrop={onDrop}
>
	<Icon name="upload" size={36} />
	<strong>Choose files</strong>
	<span class="muted">or drop them here</span>
	<input
		class="sr-only"
		type="file"
		multiple
		accept={ACCEPT_ATTR}
		onchange={(e) => {
			add(e.currentTarget.files);
			e.currentTarget.value = '';
		}}
	/>
</label>

{#if items.length}
	<p class="muted summary">{doneCount} of {items.length} added</p>
	<ul class="queue">
		{#each items as item (item.key)}
			<li>
				<div class="line">
					<span class="name">{item.title}</span>
					<span
						class="badge"
						class:ok={item.status === 'done' || item.status === 'duplicate'}
						class:warn={item.status === 'error'}>{LABEL[item.status]}</span
					>
				</div>
				{#if item.status === 'uploading'}
					<progress max="1" value={item.progress} aria-label="Upload progress for {item.title}"></progress>
				{/if}
				{#if item.message}<div class="muted small" class:error={item.status === 'error'}>{item.message}</div>{/if}
			</li>
		{/each}
	</ul>
	{#if doneCount}<a class="btn" href="/">Go to library</a>{/if}
{/if}

<style>
	.title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.drop {
		display: grid;
		justify-items: center;
		gap: 0.35rem;
		padding: 2.5rem 1rem;
		margin: 1rem 0 1.5rem;
		border: 2px dashed var(--line);
		border-radius: var(--radius);
		background: var(--bg-raised);
		cursor: pointer;
		text-align: center;
	}

	.drop.dragging {
		border-color: var(--accent);
	}

	@media (hover: hover) {
		.drop:hover {
			border-color: var(--accent);
		}
	}

	.drop:focus-within {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.summary {
		font-size: 0.85rem;
	}

	.queue {
		list-style: none;
		padding: 0;
		margin: 0 0 1.5rem;
		display: grid;
		gap: 0.5rem;
	}

	.queue li {
		padding: 0.65rem 0.8rem;
		border-radius: 10px;
		background: var(--bg-raised);
	}

	.line {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		align-items: center;
	}

	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	progress {
		width: 100%;
		height: 6px;
		margin-top: 0.4rem;
		accent-color: var(--accent);
	}

	.small {
		font-size: 0.8rem;
		margin-top: 0.25rem;
	}
</style>
