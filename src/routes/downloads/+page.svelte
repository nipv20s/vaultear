<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import TrackList from '#lib/components/TrackList.svelte';
	import { formatBytes } from '#lib/media.ts';
	import { downloads } from '#lib/offline.svelte.ts';
	import { player } from '#lib/player.svelte.ts';

	// Everything here comes from this device's storage, so the page works with no network.
	const tracks = $derived(downloads.list);

	async function removeAll() {
		if (!confirm('Remove every download from this device?')) return;
		for (const t of tracks) await downloads.remove(t.id);
	}
</script>

<svelte:head><title>Downloads · VaultEar</title></svelte:head>

<h1>Downloads</h1>
<p class="muted">
	Tracks saved on this device play without a connection.
	{#if downloads.usage}
		Using {formatBytes(downloads.usage.used)}{downloads.usage.quota ? ` of ${formatBytes(downloads.usage.quota)} available` : ''}.
	{/if}
</p>

{#if !downloads.supported && downloads.ready}
	<div class="card"><p>This browser can't store music for offline playback.</p></div>
{:else if !downloads.ready}
	<p class="muted">Loading…</p>
{:else if tracks.length === 0}
	<div class="card empty">
		<p>Nothing downloaded yet.</p>
		<p class="muted">Use the <Icon name="download" size={18} /> button next to a track in your library.</p>
		<p class="muted small">On iPhone and iPad, add VaultEar to your Home Screen first (Share, then Add to Home Screen) so downloads are kept.</p>
	</div>
{:else}
	<div class="bar">
		<button class="btn primary" onclick={() => player.play(tracks, 0)}><Icon name="play" size={20} />Play all</button>
		<button class="btn danger" onclick={removeAll}>Remove all</button>
	</div>
	<TrackList {tracks} showOwner manage={false} />
{/if}

<style>
	.bar {
		display: flex;
		gap: 0.5rem;
		margin: 1rem 0;
	}

	.empty {
		text-align: center;
	}

	.small {
		font-size: 0.85rem;
	}
</style>
