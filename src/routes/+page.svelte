<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import TrackList from '#lib/components/TrackList.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let query = $state('');

	const filtered = $derived.by(() => {
		const q = query.trim().toLowerCase();
		if (!q) return data.tracks;
		return data.tracks.filter((t) =>
			[t.title, t.artist, t.album, t.genre].some((v) => v?.toLowerCase().includes(q))
		);
	});
</script>

<svelte:head><title>Library · VaultEar</title></svelte:head>

<header class="head">
	<h1>Library</h1>
	<div class="tabs" role="tablist">
		<a href="?view=mine" role="tab" aria-selected={data.scope === 'mine'} class:active={data.scope === 'mine'}>My tracks</a>
		<a href="?view=group" role="tab" aria-selected={data.scope === 'group'} class:active={data.scope === 'group'}>Shared with group</a>
	</div>
	<label class="search">
		<Icon name="search" size={20} />
		<span class="sr-only">Search</span>
		<input class="input" type="search" placeholder="Search title, artist, album, genre" bind:value={query} />
	</label>
</header>

{#if data.tracks.length === 0}
	<div class="empty card">
		{#if data.scope === 'mine'}
			<p>Your vault is empty.</p>
			<a class="btn primary" href="/upload"><Icon name="upload" size={20} />Upload music</a>
		{:else}
			<p class="muted">Nobody has shared tracks yet. Use the share button on a track to add it here.</p>
		{/if}
	</div>
{:else}
	<p class="muted count">{filtered.length} of {data.tracks.length} tracks</p>
	<TrackList tracks={filtered} showOwner={data.scope === 'group'} onchange={() => invalidateAll()} />
{/if}

<style>
	.head {
		display: grid;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	.head h1 {
		margin: 0;
	}

	.tabs {
		display: flex;
		gap: 0.5rem;
	}

	.tabs a {
		padding: 0.4rem 0.9rem;
		border-radius: 999px;
		background: var(--bg-raised);
		color: var(--text-dim);
		font-weight: 600;
		font-size: 0.9rem;
	}

	.tabs a.active {
		background: var(--text);
		color: var(--bg);
	}

	.search {
		position: relative;
		display: block;
		color: var(--text-dim);
	}

	.search :global(svg) {
		position: absolute;
		left: 0.8rem;
		top: 50%;
		transform: translateY(-50%);
	}

	.search input {
		padding-left: 2.6rem;
	}

	.empty {
		text-align: center;
		padding: 2.5rem 1rem;
	}

	.count {
		font-size: 0.85rem;
		margin: 0 0 0.5rem;
	}
</style>
