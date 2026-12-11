<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import RuleEditor from '#lib/components/RuleEditor.svelte';
	import TrackList from '#lib/components/TrackList.svelte';
	import { plural } from '#lib/media.ts';
	import { downloads } from '#lib/offline.svelte.ts';
	import { player } from '#lib/player.svelte.ts';
	import type { SmartRules } from '#lib/smart.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const p = $derived(data.playlist);

	let mode = $state<'view' | 'rename' | 'rules'>('view');
	let name = $state('');
	let rules = $state<SmartRules | null>(null);
	let busy = $state(false);
	let message = $state('');

	const notDownloaded = $derived(data.tracks.filter((t) => !downloads.has(t.id)));
	/** True while any of this playlist's tracks is downloading, so the batch can't start twice. */
	const downloading = $derived(data.tracks.some((t) => t.id in downloads.progress));

	async function send(method: string, url: string, body?: unknown) {
		busy = true;
		message = '';
		try {
			const res = await fetch(url, {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: body === undefined ? undefined : JSON.stringify(body)
			});
			if (!res.ok) {
				message = (await res.json().catch(() => null))?.message ?? 'Something went wrong';
				return false;
			}
			return true;
		} catch {
			message = navigator.onLine ? 'Something went wrong' : "You're offline";
			return false;
		} finally {
			busy = false;
		}
	}

	function startRename() {
		name = p.name;
		mode = 'rename';
	}

	function startRules() {
		rules = structuredClone($state.snapshot(p.rules)) as SmartRules;
		mode = 'rules';
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		const body = mode === 'rename' ? { name } : { rules };
		if (await send('PATCH', `/api/playlists/${p.id}`, body)) {
			mode = 'view';
			await invalidateAll();
		}
	}

	async function remove() {
		if (!confirm(`Delete the playlist "${p.name}"? The tracks stay in your library.`)) return;
		if (await send('DELETE', `/api/playlists/${p.id}`)) await goto('/playlists');
	}

	async function move(trackId: string, dir: -1 | 1) {
		const i = data.tracks.findIndex((t) => t.id === trackId);
		// Moving down one place means: put it before the track two places below.
		const before = dir === -1 ? data.tracks[i - 1]?.id : (data.tracks[i + 2]?.id ?? null);
		if (before === undefined) return;
		if (await send('POST', `/api/playlists/${p.id}/tracks`, { move: { trackId, before } })) await invalidateAll();
	}

	function playAll(shuffle = false) {
		if (!data.tracks.length) return;
		player.setShuffle(shuffle);
		player.play(data.tracks, shuffle ? Math.floor(Math.random() * data.tracks.length) : 0);
	}
</script>

<svelte:head><title>{p.name} · VaultEar</title></svelte:head>

<a class="back muted" href="/playlists">‹ Playlists</a>

<header class="head">
	<div class="art" class:smart={p.kind === 'smart'}><Icon name={p.kind === 'smart' ? 'auto' : 'playlist'} size={40} /></div>
	<div class="info">
		<span class="kind muted">{p.system ? 'Built-in' : p.kind === 'smart' ? 'Smart playlist' : 'Playlist'}</span>
		<h1>{p.name}</h1>
		{#if p.summary}<p class="muted summary">{p.summary}</p>{/if}
		<p class="muted">{plural(data.tracks.length, 'track')}</p>
	</div>
</header>

<div class="actions">
	<button class="btn primary" disabled={!data.tracks.length} onclick={() => playAll()}><Icon name="play" size={20} />Play all</button>
	<button class="btn" disabled={!data.tracks.length} onclick={() => playAll(true)}><Icon name="shuffle" size={20} />Shuffle</button>
	{#if downloads.supported && notDownloaded.length}
		<button class="btn" disabled={downloading} onclick={() => downloads.downloadAll(notDownloaded)}>
			<Icon name="download" size={20} />{downloading ? 'Downloading…' : `Download ${notDownloaded.length}`}
		</button>
	{/if}
</div>
{#if !p.system}
	<div class="actions secondary">
		<button class="btn small" onclick={startRename}><Icon name="edit" size={18} />Rename</button>
		{#if p.kind === 'smart'}<button class="btn small" onclick={startRules}><Icon name="auto" size={18} />Edit rules</button>{/if}
		<button class="btn small danger" onclick={remove}><Icon name="trash" size={18} />Delete</button>
	</div>
{/if}

{#if message}<p class="error" role="alert">{message}</p>{/if}

{#if mode !== 'view'}
	<form class="card editor" onsubmit={save}>
		{#if mode === 'rename'}
			<label class="name">Name<input class="input" required maxlength="100" bind:value={name} /></label>
		{:else if rules}
			<RuleEditor bind:rules />
		{/if}
		<div class="row">
			<button type="button" class="btn" onclick={() => (mode = 'view')}>Cancel</button>
			<button class="btn primary" disabled={busy}>Save</button>
		</div>
	</form>
{/if}

{#if data.tracks.length}
	<TrackList
		tracks={data.tracks}
		showOwner
		playlistId={p.kind === 'manual' && !p.system ? p.id : undefined}
		onchange={() => invalidateAll()}
		onmove={move}
	/>
{:else}
	<p class="muted empty">
		{p.kind === 'smart'
			? 'No tracks match these rules yet.'
			: 'This playlist is empty. Use the ⋮ menu on any track to add it here.'}
	</p>
{/if}

<style>
	.back {
		display: inline-block;
		margin-bottom: 0.75rem;
		font-size: 0.9rem;
	}

	.head {
		display: flex;
		align-items: flex-end;
		gap: 1rem;
		margin-bottom: 1rem;
	}

	.art {
		flex: none;
		width: 6rem;
		height: 6rem;
		border-radius: 12px;
		display: grid;
		place-items: center;
		background: var(--bg-raised);
		color: var(--text-dim);
	}

	.art.smart {
		color: var(--accent);
	}

	.info {
		min-width: 0;
	}

	.info h1 {
		margin: 0.1rem 0 0.25rem;
		overflow-wrap: anywhere;
	}

	.info p {
		margin: 0;
		font-size: 0.9rem;
	}

	.kind {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-weight: 700;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}

	.actions.secondary {
		margin-top: -0.4rem;
	}

	.editor {
		display: grid;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	.name {
		display: grid;
		gap: 0.3rem;
		font-weight: 600;
	}

	.row {
		display: flex;
		gap: 0.5rem;
		justify-content: flex-end;
	}

	.empty {
		padding: 2rem 0;
		text-align: center;
	}
</style>
