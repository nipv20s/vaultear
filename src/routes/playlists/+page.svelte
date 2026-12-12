<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { plural } from '#lib/media.ts';
	import RuleEditor from '#lib/components/RuleEditor.svelte';
	import type { SmartRules } from '#lib/smart.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let creating = $state<'manual' | 'smart' | null>(null);
	let name = $state('');
	let rules = $state<SmartRules>(freshRules());
	let busy = $state(false);
	let message = $state('');
	let enrichMsg = $state('');

	function freshRules(): SmartRules {
		return { match: 'all', rules: [{ field: 'genre', op: 'is', value: '' }], sort: 'added', limit: 200 };
	}

	async function post(url: string, body: unknown) {
		busy = true;
		message = '';
		try {
			const res = await fetch(url, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			const out = await res.json().catch(() => ({}));
			if (!res.ok) {
				message = out?.message ?? 'Something went wrong';
				return null;
			}
			return out as { id?: string };
		} catch {
			message = navigator.onLine ? 'Something went wrong' : "You're offline";
			return null;
		} finally {
			busy = false;
		}
	}

	async function create(e: SubmitEvent) {
		e.preventDefault();
		const body = creating === 'smart' ? { kind: 'smart', name, rules } : { kind: 'manual', name };
		const out = await post('/api/playlists', body);
		if (out?.id) await goto(`/playlists/${out.id}`);
	}

	function startCreate(kind: 'manual' | 'smart') {
		creating = kind;
		name = '';
		rules = freshRules();
		message = '';
	}

	async function suggestion(key: string, action: 'accept' | 'dismiss') {
		const out = await post('/api/suggestions', { key, action });
		if (!out) return;
		if (action === 'accept' && out.id) await goto(`/playlists/${out.id}`);
		else await invalidateAll();
	}

	/** Runs the lookups in small batches until none are left, so each request stays short. */
	async function fillMissing() {
		busy = true;
		enrichMsg = 'Looking up missing info…';
		let updated = 0;
		try {
			for (let guard = 0; guard < 500; guard++) {
				const res = await fetch('/api/enrich', { method: 'POST' });
				if (!res.ok) {
					enrichMsg = (await res.json().catch(() => null))?.message ?? 'Lookup stopped';
					break;
				}
				const r: { processed: number; updated: number; remaining: number } = await res.json();
				updated += r.updated;
				enrichMsg = `Looking up missing info… ${r.remaining} left`;
				if (!r.processed || !r.remaining) {
					enrichMsg = `Done. Filled in details for ${updated} track${updated === 1 ? '' : 's'}.`;
					break;
				}
			}
		} catch {
			enrichMsg = 'Lookup stopped: connection lost';
		} finally {
			busy = false;
			await invalidateAll();
		}
	}
</script>

<svelte:head><title>Playlists · VaultEar</title></svelte:head>

<h1>Playlists</h1>

{#if message}<p class="error" role="alert">{message}</p>{/if}

<section aria-labelledby="yours">
	<div class="section-head">
		<h2 id="yours">Your playlists</h2>
		<div class="buttons">
			<button class="btn small" onclick={() => startCreate('manual')}><Icon name="add" size={18} />New</button>
			<button class="btn small" onclick={() => startCreate('smart')}><Icon name="auto" size={18} />New smart</button>
		</div>
	</div>

	{#if creating}
		<form class="card create" onsubmit={create}>
			<label class="name">
				{creating === 'smart' ? 'Smart playlist name' : 'Playlist name'}
				<input class="input" required maxlength="100" bind:value={name} />
			</label>
			{#if creating === 'smart'}
				<p class="muted hint">Smart playlists fill and update themselves from rules.</p>
				<RuleEditor bind:rules />
			{/if}
			<div class="row">
				<button type="button" class="btn" onclick={() => (creating = null)}>Cancel</button>
				<button class="btn primary" disabled={busy || !name.trim()}>Create</button>
			</div>
		</form>
	{/if}

	<ul class="grid">
		<li>
			<a class="tile" href="/most-played">
				<span class="art hot"><Icon name="chart" size={28} /></span>
				<span class="text"><strong>Most played</strong><span class="muted">Your top tracks with play counts</span></span>
			</a>
		</li>
		{#each data.system as s (s.id)}
			<li>
				<a class="tile" href="/playlists/{s.id}">
					<span class="art sys"><Icon name="auto" size={28} /></span>
					<span class="text"><strong>{s.name}</strong><span class="muted">{plural(s.count, 'track')} · last 30 days</span></span>
				</a>
			</li>
		{/each}
		{#each data.playlists as p (p.id)}
			<li>
				<a class="tile" href="/playlists/{p.id}">
					<span class="art" class:smart={p.kind === 'smart'}><Icon name={p.kind === 'smart' ? 'auto' : 'playlist'} size={28} /></span>
					<span class="text">
						<strong>{p.name}</strong>
						<span class="muted">{p.shared ? 'Shared · ' : ''}{plural(p.count, 'track')}{p.summary ? ` · ${p.summary}` : ''}</span>
					</span>
				</a>
			</li>
		{/each}
	</ul>
</section>

{#if data.sharedWithMe.length}
	<section aria-labelledby="shared">
		<h2 id="shared">Shared with you</h2>
		<ul class="grid">
			{#each data.sharedWithMe as p (p.id)}
				<li>
					<a class="tile" href="/playlists/{p.id}">
						<span class="art" class:smart={p.kind === 'smart'}><Icon name={p.kind === 'smart' ? 'auto' : 'playlist'} size={28} /></span>
						<span class="text">
							<strong>{p.name}</strong>
							<span class="muted">from {p.ownerName} · {plural(p.count, 'track')}</span>
						</span>
					</a>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section aria-labelledby="sugg">
	<h2 id="sugg">Suggested for you</h2>
	{#if data.suggestions.length}
		<p class="muted hint">Built from genres, years, artists, tempo and what you play together. Not every guess will fit.</p>
		<ul class="suggestions">
			{#each data.suggestions as s (s.key)}
				<li class="card">
					<div class="text">
						<strong>{s.name}</strong>
						<span class="muted">{s.reason} · {plural(s.count, 'track')}</span>
						<span class="muted sample">{s.sample.filter(Boolean).join(', ')}{s.count > 3 ? '…' : ''}</span>
					</div>
					<div class="row">
						<button class="btn small" disabled={busy} onclick={() => suggestion(s.key, 'dismiss')}>Dismiss</button>
						<button class="btn small primary" disabled={busy} onclick={() => suggestion(s.key, 'accept')}>Add</button>
					</div>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="muted">
			{data.libraryCount < 8
				? 'Suggestions appear once you have a few more tracks with genre, year or artist info.'
				: 'No new suggestions right now. They appear as your library and listening grow.'}
		</p>
	{/if}

	{#if data.enrich.enabled && data.enrich.pending > 0}
		<div class="card enrich">
			<p>
				{data.enrich.pending} of your tracks have not been checked for missing album, year or genre. Better info means better
				suggestions.
			</p>
			<p class="muted hint">This sends artist and title to {data.enrich.services}. Your own edits are never changed.</p>
			<button class="btn small" disabled={busy} onclick={fillMissing}>Fill in missing info</button>
		</div>
	{/if}
	{#if enrichMsg}<p class="muted" role="status">{enrichMsg}</p>{/if}
</section>

<style>
	section {
		margin-bottom: 2rem;
	}

	.section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.buttons,
	.row {
		display: flex;
		gap: 0.5rem;
		justify-content: flex-end;
	}

	.create {
		display: grid;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	.name {
		display: grid;
		gap: 0.3rem;
		font-weight: 600;
	}

	.hint {
		font-size: 0.85rem;
		margin: 0 0 0.5rem;
	}

	.grid,
	.suggestions {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.5rem;
	}

	@media (min-width: 640px) {
		.grid {
			grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
		}
	}

	.tile {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.5rem;
		border-radius: 12px;
		color: inherit;
	}

	@media (hover: hover) {
		.tile:hover {
			background: var(--bg-raised);
		}
	}

	.art {
		flex: none;
		width: 3.5rem;
		height: 3.5rem;
		border-radius: 8px;
		display: grid;
		place-items: center;
		background: var(--bg-raised);
		color: var(--text-dim);
	}

	.art.smart,
	.art.sys {
		color: var(--accent);
	}

	.art.hot {
		background: var(--accent);
		color: var(--bg);
	}

	.text {
		min-width: 0;
		display: grid;
	}

	.text > * {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.text .muted {
		font-size: 0.85rem;
	}

	.suggestions li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.sample {
		font-style: italic;
	}

	.enrich {
		margin-top: 1rem;
	}

	.enrich p {
		margin: 0 0 0.5rem;
	}
</style>
