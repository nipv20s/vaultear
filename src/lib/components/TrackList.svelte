<script lang="ts">
	import { formatDuration } from '#lib/media.ts';
	import { downloads } from '#lib/offline.svelte.ts';
	import { player } from '#lib/player.svelte.ts';
	import type { TrackView } from '#lib/types.ts';
	import Icon from './Icon.svelte';
	import TrackMenu from './TrackMenu.svelte';

	let {
		tracks,
		showOwner = false,
		counts,
		manage = true,
		playlistId,
		onchange,
		onmove
	}: {
		tracks: TrackView[];
		showOwner?: boolean;
		/** Play counts by track id, shown in place of the duration (Most Played). */
		counts?: Record<string, number>;
		/** Show share and delete for the user's own tracks. Off where deleting would surprise (Downloads). */
		manage?: boolean;
		/** Set when the list is a manual playlist: the menu offers reordering and removal. */
		playlistId?: string;
		onchange?: () => void;
		onmove?: (trackId: string, dir: -1 | 1) => void;
	} = $props();

	let menuFor = $state<number | null>(null);

	function toggleDownload(t: TrackView) {
		if (downloads.has(t.id)) {
			if (confirm(`Remove "${t.title}" from this device?`)) downloads.remove(t.id);
		} else {
			downloads.download(t);
		}
	}
</script>

<ol class="tracks">
	{#each tracks as t, i (t.id)}
		{@const playing = player.current?.id === t.id}
		<li class:playing>
			<button
				class="row"
				onclick={() => (playing ? player.toggle() : player.play(tracks, i))}
				aria-label="{playing && player.playing ? 'Pause' : 'Play'} {t.title}"
			>
				<span class="num">
					{#if playing && player.playing}<Icon name="pause" size={18} />{:else}{counts ? i + 1 : ''}{#if !counts}<Icon name="play" size={18} />{/if}{/if}
				</span>
				<span class="text">
					<span class="title">{t.title}</span>
					<span class="sub muted">
						{t.artist ?? 'Unknown artist'}{#if t.album}<span class="dot">{' · '}</span>{t.album}{/if}
						{#if showOwner && !t.isMine}<span class="dot">{' · '}</span>from {t.ownerName}{/if}
					</span>
				</span>
				<span class="meta muted">
					{#if counts}<strong>{counts[t.id] ?? 0}</strong> {(counts[t.id] ?? 0) === 1 ? 'play' : 'plays'}{:else}{formatDuration(t.durationMs)}{/if}
				</span>
			</button>
			<div class="actions">
				{#if downloads.supported}
					{@const pct = downloads.progress[t.id]}
					{@const failed = downloads.errors[t.id]}
					<button
						class="icon-btn"
						class:on={downloads.has(t.id)}
						class:failed={!!failed && !downloads.has(t.id)}
						disabled={pct !== undefined}
						onclick={() => toggleDownload(t)}
						title={downloads.errors[t.id] ?? (downloads.has(t.id) ? 'Downloaded' : 'Download for offline')}
					>
						{#if pct !== undefined}
							<span class="pct">{Math.round(pct * 100)}%</span>
						{:else}
							<Icon
								name={downloads.has(t.id) ? 'downloaded' : 'download'}
								size={20}
								label={downloads.has(t.id)
									? `Remove download of ${t.title}`
									: failed
										? `Download of ${t.title} failed (${failed}). Try again`
										: `Download ${t.title}`}
							/>
						{/if}
					</button>
				{/if}
				<button class="icon-btn" onclick={() => (menuFor = i)} aria-haspopup="dialog" title="More">
					<Icon name="more" size={20} label="More options for {t.title}" />
				</button>
			</div>
		</li>
	{/each}
</ol>

{#if menuFor !== null && tracks[menuFor]}
	{@const i = menuFor}
	<TrackMenu
		track={tracks[i]}
		{manage}
		{playlistId}
		canMoveUp={i > 0}
		canMoveDown={i < tracks.length - 1}
		onclose={() => (menuFor = null)}
		{onchange}
		onmove={(dir) => onmove?.(tracks[i].id, dir)}
	/>
{/if}

<style>
	.tracks {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li {
		display: flex;
		align-items: center;
		border-radius: 10px;
	}

	@media (hover: hover) {
		li:hover {
			background: var(--bg-raised);
		}
	}

	.row {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.55rem 0.5rem;
		background: none;
		border: 0;
		text-align: left;
		cursor: pointer;
		border-radius: 10px;
	}

	.num {
		width: 1.75rem;
		flex: none;
		display: grid;
		place-items: center;
		color: var(--text-dim);
		font-variant-numeric: tabular-nums;
	}

	.text {
		flex: 1;
		min-width: 0;
		display: grid;
	}

	.title,
	.sub {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.title {
		font-weight: 600;
	}

	.playing .title,
	.playing .num {
		color: var(--accent);
	}

	.sub {
		font-size: 0.85rem;
	}

	.meta {
		flex: none;
		font-size: 0.85rem;
		font-variant-numeric: tabular-nums;
	}

	.actions {
		display: flex;
		flex: none;
	}

	.icon-btn {
		color: var(--text-dim);
	}

	.pct {
		font-size: 0.7rem;
		font-variant-numeric: tabular-nums;
	}

	.icon-btn.on {
		color: var(--accent);
	}

	/* A failed download shows in red on the button itself: phones never show the tooltip. */
	.icon-btn.failed {
		color: var(--danger);
	}
</style>
