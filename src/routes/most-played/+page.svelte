<script lang="ts">
	import TrackList from '#lib/components/TrackList.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const periods = [
		{ id: 'all', label: 'All time' },
		{ id: '30d', label: 'Last 30 days' },
		{ id: 'year', label: 'This year' }
	] as const;
</script>

<svelte:head><title>Most Played · VaultEar</title></svelte:head>

<h1>Most Played</h1>
<p class="muted">A play counts after 30 seconds, or half the track if it's shorter than a minute.</p>

<nav class="periods" aria-label="Period">
	{#each periods as p (p.id)}
		<a href="?period={p.id}" class:active={data.period === p.id} aria-current={data.period === p.id ? 'page' : undefined}>{p.label}</a>
	{/each}
</nav>

{#if data.tracks.length}
	<TrackList tracks={data.tracks} counts={data.counts} />
{:else}
	<div class="card empty"><p class="muted">No counted plays in this period yet.</p></div>
{/if}

<style>
	.periods {
		display: flex;
		gap: 0.5rem;
		margin: 1rem 0;
		flex-wrap: wrap;
	}

	.periods a {
		padding: 0.4rem 0.9rem;
		border-radius: 999px;
		background: var(--bg-raised);
		color: var(--text-dim);
		font-weight: 600;
		font-size: 0.9rem;
	}

	.periods a.active {
		background: var(--text);
		color: var(--bg);
	}

	.empty {
		text-align: center;
	}
</style>
