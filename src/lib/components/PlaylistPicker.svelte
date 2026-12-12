<script lang="ts">
	import { onMount } from 'svelte';
	import { formatDuration, plural } from '#lib/media.ts';
	import type { PlaylistReview } from '#lib/types.ts';

	let { id, onchange, oncancel }: { id: string; onchange: () => void | Promise<void>; oncancel: () => void } = $props();

	let review = $state<PlaylistReview | null>(null);
	let picked = $state<Record<string, boolean>>({});
	let name = $state('');
	let busy = $state(false);
	let message = $state('');

	const chosen = $derived(review?.entries.filter((e) => picked[e.id]) ?? []);
	const toDownload = $derived(chosen.filter((e) => !e.have).length);
	const all = $derived(!!review && chosen.length === review.entries.length);

	async function load() {
		message = '';
		try {
			const res = await fetch(`/api/imports/${id}`);
			const out = await res.json().catch(() => null);
			if (!res.ok || !out) throw new Error(out?.message ?? "Couldn't load the playlist");
			const r = out as PlaylistReview;
			// Songs that may already be here start unticked: the owner decides.
			picked = Object.fromEntries(r.entries.map((e) => [e.id, !e.maybe]));
			name = r.title.slice(0, 100);
			review = r;
		} catch (e) {
			message = navigator.onLine ? (e as Error).message : "You're offline";
		}
	}
	onMount(() => void load());

	function toggleAll() {
		const on = !all;
		picked = Object.fromEntries(review!.entries.map((e) => [e.id, on]));
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		message = '';
		try {
			const res = await fetch(`/api/imports/${id}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'choose', ids: chosen.map((c) => c.id), name })
			});
			if (!res.ok) message = (await res.json().catch(() => null))?.message ?? 'Something went wrong';
			else await onchange();
		} catch {
			message = navigator.onLine ? 'Something went wrong' : "You're offline";
		} finally {
			busy = false;
		}
	}
</script>

{#if message}<p class="error" role="alert">{message}</p>{/if}

{#if !review}
	{#if message}
		<div class="row">
			<button type="button" class="btn small" onclick={oncancel}>Cancel</button>
			<button type="button" class="btn small" onclick={load}>Try again</button>
		</div>
	{:else}
		<p class="muted">Loading the playlist…</p>
	{/if}
{:else}
	<form onsubmit={submit}>
		<h3>Pick songs to import</h3>
		<label class="name">
			Playlist name
			<input class="input" required maxlength="100" bind:value={name} />
		</label>
		<div class="bar">
			<span class="muted">{chosen.length} of {plural(review.entries.length, 'song')} picked</span>
			<button type="button" class="btn small" onclick={toggleAll}>{all ? 'Pick none' : 'Pick all'}</button>
		</div>
		<ul>
			{#each review.entries as e (e.id)}
				<li>
					<label>
						<input type="checkbox" bind:checked={picked[e.id]} />
						<span class="text">
							<strong>{e.title}</strong>
							<span class="muted">{e.artist ?? 'Unknown artist'}{e.durationMs ? ` · ${formatDuration(e.durationMs)}` : ''}</span>
							{#if e.have}<span class="have">Already in your library, no download needed</span>{/if}
							{#if e.maybe}<span class="maybe">You may already have this: {e.maybe}</span>{/if}
						</span>
					</label>
				</li>
			{/each}
		</ul>
		{#if review.omitted}
			<p class="muted">{plural(review.omitted, 'more video')} can't be listed here: private, removed or past the first 100.</p>
		{/if}
		<div class="row">
			<button type="button" class="btn" disabled={busy} onclick={oncancel}>Cancel</button>
			<button class="btn primary" disabled={busy || !chosen.length || !name.trim()}>
				{toDownload ? `Import ${plural(toDownload, 'song')}` : 'Create playlist'}
			</button>
		</div>
	</form>
{/if}

<style>
	form {
		display: grid;
		gap: 0.75rem;
	}

	h3,
	p {
		margin: 0;
	}

	.name {
		display: grid;
		gap: 0.3rem;
		font-weight: 600;
	}

	.bar,
	.row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.bar {
		justify-content: space-between;
	}

	.row {
		justify-content: flex-end;
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		max-height: 60dvh;
		overflow-y: auto;
	}

	li label {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		padding: 0.55rem 0.25rem;
		cursor: pointer;
	}

	input[type='checkbox'] {
		flex: none;
		width: 1.25rem;
		height: 1.25rem;
		margin: 0.1rem 0 0;
		accent-color: var(--accent);
	}

	.text {
		min-width: 0;
		display: grid;
		overflow-wrap: anywhere;
	}

	.text > span {
		font-size: 0.85rem;
	}

	.have {
		color: var(--accent);
	}

	.maybe {
		color: var(--warn);
	}
</style>
