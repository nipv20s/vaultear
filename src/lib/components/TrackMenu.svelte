<script lang="ts">
	import { untrack } from 'svelte';
	import { KNOWN_GENRES } from '#lib/genres.ts';
	import { downloads } from '#lib/offline.svelte.ts';
	import { player } from '#lib/player.svelte.ts';
	import type { TrackView } from '#lib/types.ts';
	import Icon from './Icon.svelte';

	let {
		track,
		manage,
		playlistId,
		canMoveUp = false,
		canMoveDown = false,
		onclose,
		onchange,
		onmove
	}: {
		track: TrackView;
		/** Offer share, edit and delete for the user's own track. */
		manage: boolean;
		/** Set inside a manual playlist: offers removing the track from it. */
		playlistId?: string;
		canMoveUp?: boolean;
		canMoveDown?: boolean;
		onclose: () => void;
		onchange?: () => void;
		onmove?: (dir: -1 | 1) => void;
	} = $props();

	type View = 'main' | 'add' | 'edit';
	let view = $state<View>('main');
	let dialog: HTMLDialogElement;
	let busy = $state(false);
	let message = $state('');
	type ListRef = { id: string; name: string; shared: boolean };
	let lists = $state<ListRef[] | null>(null);
	/** The shared playlist this private track was just added to: ask about sharing the track too. */
	let askFor = $state<ListRef | null>(null);
	let newName = $state('');
	let added = $state('');

	// Edit form: a copy of the track's values when the menu opened, edited independently.
	const seed = untrack(() => track);
	let title = $state(seed.title);
	let artist = $state(seed.artist ?? '');
	let album = $state(seed.album ?? '');
	let genre = $state(seed.genre ?? '');
	let year = $state(seed.year ? String(seed.year) : '');

	$effect(() => {
		dialog.showModal();
	});

	async function send(url: string, method: string, body?: unknown): Promise<Record<string, unknown> | null> {
		busy = true;
		message = '';
		try {
			const res = await fetch(url, {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: body === undefined ? undefined : JSON.stringify(body)
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				message = data?.message ?? 'Something went wrong';
				return null;
			}
			return data;
		} catch {
			message = navigator.onLine ? 'Something went wrong' : "You're offline";
			return null;
		} finally {
			busy = false;
		}
	}

	async function openAdd() {
		view = 'add';
		const res = await fetch('/api/playlists').catch(() => null);
		if (!res?.ok) {
			message = navigator.onLine ? "Couldn't load your playlists" : "You're offline";
			lists = [];
			return;
		}
		const all: (ListRef & { kind: string })[] = await res.json();
		lists = all.filter((p) => p.kind === 'manual');
	}

	async function addTo(p: ListRef) {
		askFor = null;
		const r = await send(`/api/playlists/${p.id}/tracks`, 'POST', { add: [track.id] });
		if (!r) return;
		added = r.added ? `Added to ${p.name}` : `Already in ${p.name}`;
		if (p.shared && track.isMine && !track.shared) askFor = p;
	}

	async function createWith(e: SubmitEvent) {
		e.preventDefault();
		const name = newName.trim();
		if (!name) return;
		const r = await send('/api/playlists', 'POST', { kind: 'manual', name, trackIds: [track.id] });
		if (r) {
			askFor = null;
			added = `Added to ${name}`;
			newName = '';
			lists = [...(lists ?? []), { id: String(r.id), name, shared: false }];
		}
	}

	async function saveEdit(e: SubmitEvent) {
		e.preventDefault();
		const y = year.trim() ? Number(year) : null;
		if (y !== null && (!Number.isInteger(y) || y < 1000 || y > 3000)) {
			message = 'Year must be a four-digit year';
			return;
		}
		const r = await send(`/api/tracks/${track.id}`, 'PATCH', {
			meta: { title: title.trim(), artist: artist.trim() || null, album: album.trim() || null, genre: genre.trim() || null, year: y }
		});
		if (r) done();
	}

	async function toggleShare() {
		if (await send(`/api/tracks/${track.id}`, 'PATCH', { shared: !track.shared })) done();
	}

	async function removeFromPlaylist() {
		if (await send(`/api/playlists/${playlistId}/tracks`, 'POST', { remove: [track.id] })) done();
	}

	async function deleteTrack() {
		if (!confirm(`Delete "${track.title}"? This removes the file for good.`)) return;
		if (await send(`/api/tracks/${track.id}`, 'DELETE')) {
			// The file is gone: stop it if it's playing, and drop any downloaded copy.
			player.forget(track.id);
			if (downloads.has(track.id)) await downloads.remove(track.id);
			done();
		}
	}

	function move(dir: -1 | 1) {
		onmove?.(dir);
		dialog.close();
	}

	function done() {
		onchange?.();
		dialog.close();
	}
</script>

<dialog
	bind:this={dialog}
	class="sheet"
	aria-labelledby="menu-title"
	onclose={onclose}
	onclick={(e) => e.target === dialog && dialog.close()}
>
	<header>
		<div class="who">
			<strong id="menu-title">{track.title}</strong>
			<span class="muted">{track.artist ?? 'Unknown artist'}</span>
		</div>
		<button class="icon-btn" onclick={() => dialog.close()}><Icon name="close" size={22} label="Close" /></button>
	</header>

	{#if message}<p class="error" role="alert">{message}</p>{/if}

	{#if view === 'main'}
		<ul class="items">
			<li><button onclick={openAdd}><Icon name="playlist" size={22} />Add to playlist</button></li>
			{#if playlistId}
				{#if canMoveUp}<li><button onclick={() => move(-1)}><Icon name="up" size={22} />Move up</button></li>{/if}
				{#if canMoveDown}<li><button onclick={() => move(1)}><Icon name="down" size={22} />Move down</button></li>{/if}
				<li><button disabled={busy} onclick={removeFromPlaylist}><Icon name="close" size={22} />Remove from this playlist</button></li>
			{/if}
			{#if manage && track.isMine}
				<li><button onclick={() => (view = 'edit')}><Icon name="edit" size={22} />Edit info</button></li>
				<li>
					<button disabled={busy} onclick={toggleShare} aria-pressed={track.shared}>
						<Icon name="share" size={22} />{track.shared ? 'Stop sharing with the group' : 'Share with the group'}
					</button>
				</li>
				<li><button class="danger" disabled={busy} onclick={deleteTrack}><Icon name="trash" size={22} />Delete track</button></li>
			{/if}
		</ul>
	{:else if view === 'add'}
		{#if added}<p class="ok" role="status">{added}</p>{/if}
		{#if askFor}
			<div class="ask" role="group" aria-labelledby="ask-share">
				<p id="ask-share">This track is private, so friends won't see it in {askFor.name}. Share it with the group too?</p>
				<div class="row">
					<button class="btn small" onclick={() => (askFor = null)}>Keep private</button>
					<button class="btn small primary" disabled={busy} onclick={toggleShare}>Share it too</button>
				</div>
			</div>
		{/if}
		{#if lists === null}
			<p class="muted">Loading playlists…</p>
		{:else}
			<ul class="items">
				{#each lists as p (p.id)}
					<li><button disabled={busy} onclick={() => addTo(p)}><Icon name="playlist" size={22} />{p.name}</button></li>
				{:else}
					<li class="muted none">No playlists yet. Make one below.</li>
				{/each}
			</ul>
		{/if}
		<form class="new" onsubmit={createWith}>
			<label class="sr-only" for="new-pl">New playlist name</label>
			<input id="new-pl" class="input" placeholder="New playlist name" maxlength="100" bind:value={newName} />
			<button class="btn primary" disabled={busy || !newName.trim()}><Icon name="add" size={20} />Create</button>
		</form>
	{:else}
		<form class="edit" onsubmit={saveEdit}>
			<label>Title<input class="input" required maxlength="300" bind:value={title} /></label>
			<label>Artist<input class="input" maxlength="300" bind:value={artist} /></label>
			<label>Album<input class="input" maxlength="300" bind:value={album} /></label>
			<div class="two">
				<label>Genre<input class="input" maxlength="100" list="genre-list" bind:value={genre} /></label>
				<label>Year<input class="input" inputmode="numeric" maxlength="4" bind:value={year} /></label>
			</div>
			<datalist id="genre-list">{#each KNOWN_GENRES as g (g)}<option value={g}></option>{/each}</datalist>
			<p class="muted hint">Your edits are kept; automatic lookups never overwrite them.</p>
			<div class="row">
				<button type="button" class="btn" onclick={() => (view = 'main')}>Back</button>
				<button class="btn primary" disabled={busy}>Save</button>
			</div>
		</form>
	{/if}
</dialog>

<style>
	.sheet {
		width: min(28rem, 100vw);
		max-height: 85dvh;
		padding: 0.75rem 1rem 1rem;
		border: 1px solid var(--line);
		border-radius: 16px;
		background: var(--bg-raised);
		color: var(--text);
	}

	.sheet::backdrop {
		background: rgb(0 0 0 / 0.55);
	}

	/* A bottom sheet on phones, where thumbs reach the bottom of the screen. */
	@media (max-width: 640px) {
		.sheet {
			margin: auto 0 0;
			width: 100vw;
			max-width: 100vw;
			border-radius: 16px 16px 0 0;
			padding-bottom: calc(1rem + var(--safe-bottom));
		}
	}

	header {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
	}

	.who {
		flex: 1;
		min-width: 0;
		display: grid;
	}

	.who > * {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.items {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.items button {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 0.85rem;
		padding: 0.8rem 0.5rem;
		background: none;
		border: 0;
		border-radius: 10px;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	@media (hover: hover) {
		.items button:hover:not(:disabled) {
			background: var(--bg);
		}
	}

	.items button:disabled {
		opacity: 0.5;
	}

	.items .danger {
		color: var(--danger);
	}

	.none {
		padding: 0.5rem;
	}

	.ok {
		color: var(--accent);
		margin: 0 0 0.5rem;
	}

	.ask {
		margin-bottom: 0.75rem;
		padding: 0.75rem;
		border-radius: 10px;
		background: var(--bg);
	}

	.ask p {
		margin: 0 0 0.6rem;
	}

	.new {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.75rem;
	}

	.edit {
		display: grid;
		gap: 0.6rem;
	}

	.edit label {
		display: grid;
		gap: 0.25rem;
		font-size: 0.85rem;
		font-weight: 600;
	}

	.two {
		display: grid;
		grid-template-columns: 2fr 1fr;
		gap: 0.5rem;
	}

	.hint {
		font-size: 0.8rem;
		margin: 0;
	}

	.row {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
</style>
