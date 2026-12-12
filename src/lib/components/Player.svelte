<script lang="ts">
	import { formatDuration, playThreshold } from '#lib/media.ts';
	import { untrack } from 'svelte';
	import { downloads } from '#lib/offline.svelte.ts';
	import { player } from '#lib/player.svelte.ts';
	import { RESTART_THRESHOLD_S } from '#lib/queue.ts';
	import { reportPlay } from '#lib/playsync.ts';
	import Icon from './Icon.svelte';

	let audio: HTMLAudioElement | undefined = $state();
	let currentTime = $state(0);
	let duration = $state(0);
	/** Why the current track cannot play, or '' when it can. */
	let failed = $state('');

	// Listening time for the current playback, used for the play-count rule.
	let listenedMs = 0;
	let lastTick = 0;
	let reportedAt = 0;
	let startedAt = 0;
	let reportedPlayId = '';

	const track = $derived(player.current);

	/** What a screen reader says for the seek bar, instead of a bare number of seconds. */
	const position = $derived(
		`${formatDuration(currentTime * 1000 || 1)}${duration ? ` of ${formatDuration(duration * 1000)}` : ''}`
	);

	function report(playId: string, trackId: string, ms: number) {
		if (!playId || ms <= 0) return;
		// Queued in localStorage when offline, sent when the connection returns.
		void reportPlay({ id: playId, trackId, listenedMs: Math.round(ms), startedAt });
	}

	/**
	 * Sends the final listening time when a playback ends or is replaced. Only plays that
	 * already counted are updated. Ids are captured per playback, because by the time this
	 * runs `player.current` may already point at the next track.
	 */
	function flushFor(playId: string, trackId: string) {
		return () => {
			if (reportedPlayId === playId && listenedMs > reportedAt) {
				reportedAt = listenedMs;
				report(playId, trackId, listenedMs);
			}
		};
	}

	// New playback: load the stream URL and reset counters.
	$effect(() => {
		const id = player.playId;
		const t = player.current;
		if (!audio || !t || !id) return;
		listenedMs = 0;
		reportedAt = 0;
		reportedPlayId = '';
		startedAt = Date.now();
		failed = '';
		// Downloaded tracks play from the device; untrack so a finishing download does not restart playback.
		audio.src = untrack(() => downloads.src(t.id));
		audio.play().catch(() => (player.playing = false));
		return flushFor(id, t.id);
	});

	// Keep the element in step with play/pause from anywhere in the UI.
	$effect(() => {
		// Read the state before any early return: an effect only re-runs for what it read, and
		// audio.src is not reactive, so returning first left this effect deaf to the pause button.
		const playing = player.playing;
		if (!audio || !audio.src) return;
		if (playing && audio.paused) audio.play().catch(() => (player.playing = false));
		if (!playing && !audio.paused) audio.pause();
	});

	// Lock screen, headphones and car controls.
	$effect(() => {
		if (!('mediaSession' in navigator) || !track) return;
		navigator.mediaSession.metadata = new MediaMetadata({
			title: track.title,
			artist: track.artist ?? '',
			album: track.album ?? ''
		});
		navigator.mediaSession.setActionHandler('play', () => (player.playing = true));
		navigator.mediaSession.setActionHandler('pause', () => (player.playing = false));
		navigator.mediaSession.setActionHandler('nexttrack', () => player.next());
		navigator.mediaSession.setActionHandler('previoustrack', previous);
		navigator.mediaSession.setActionHandler('seekto', (d) => {
			if (audio && d.seekTime != null) audio.currentTime = d.seekTime;
		});
	});

	$effect(() => {
		if ('mediaSession' in navigator) navigator.mediaSession.playbackState = player.playing ? 'playing' : 'paused';
	});

	function onTimeUpdate() {
		if (!audio || !track) return;
		currentTime = audio.currentTime;
		const now = performance.now();
		// Count only real listening: small steps while playing, not seeks.
		const step = now - lastTick;
		if (!audio.paused && lastTick && step > 0 && step < 2000) listenedMs += step;
		lastTick = now;

		const threshold = playThreshold(track.durationMs ?? (duration ? duration * 1000 : null));
		if (!reportedPlayId && listenedMs >= threshold) {
			reportedPlayId = player.playId;
			reportedAt = listenedMs;
			report(player.playId, track.id, listenedMs);
		}
	}

	/** Like most players: restart the current track once it's a few seconds in, else go back. */
	function previous() {
		if (audio && audio.currentTime > RESTART_THRESHOLD_S) {
			audio.currentTime = 0;
			currentTime = 0;
			return;
		}
		player.previous();
	}

	function onEnded() {
		// The playback effect's cleanup sends the final report when next() starts a new playback.
		if (player.repeat === 'off' && player.atEnd) {
			flushFor(player.playId, track?.id ?? '')();
		}
		player.next(true);
	}

	function seek(e: Event) {
		if (audio) audio.currentTime = Number((e.target as HTMLInputElement).value);
	}
</script>

<audio
	bind:this={audio}
	preload="auto"
	ontimeupdate={onTimeUpdate}
	onloadedmetadata={() => (duration = audio?.duration ?? 0)}
	onplay={() => {
		lastTick = performance.now();
		player.playing = true;
	}}
	onpause={() => {
		lastTick = 0;
		player.playing = false;
	}}
	onended={onEnded}
	onerror={() => {
		if (!audio?.src || !track) return;
		failed =
			!navigator.onLine && !downloads.has(track.id)
				? "You're offline and this track isn't downloaded"
				: "Can't play this track";
	}}
></audio>

{#if track}
	<section class="player" aria-label="Player">
		<div class="info">
			<div class="title">{track.title}</div>
			<div class="artist muted">
				{#if failed}<span class="error">{failed}</span>{:else}{track.artist ?? 'Unknown artist'}{/if}
			</div>
		</div>

		<div class="controls">
			<button
				class="icon-btn opt"
				class:on={player.shuffle}
				aria-pressed={player.shuffle}
				onclick={() => player.setShuffle(!player.shuffle)}><Icon name="shuffle" size={20} label="Shuffle" /></button
			>
			<button class="icon-btn" onclick={previous}><Icon name="prev" label="Previous" /></button>
			<button class="icon-btn play" onclick={() => player.toggle()}>
				<Icon name={player.playing ? 'pause' : 'play'} size={28} label={player.playing ? 'Pause' : 'Play'} />
			</button>
			<button class="icon-btn" onclick={() => player.next()}><Icon name="next" label="Next" /></button>
			<button
				class="icon-btn opt"
				class:on={player.repeat !== 'off'}
				onclick={() => player.cycleRepeat()}
				title="Repeat: {player.repeat}"
			>
				<Icon name="repeat" size={20} label="Repeat {player.repeat}" />
				{#if player.repeat === 'one'}<span class="one">1</span>{/if}
			</button>
		</div>

		<div class="seek">
			<span class="time">{formatDuration(currentTime * 1000)}</span>
			<input
				type="range"
				min="0"
				max={duration || 0}
				step="1"
				value={currentTime}
				oninput={seek}
				aria-label="Seek"
				aria-valuetext={position}
			/>
			<span class="time">{formatDuration(duration * 1000)}</span>
		</div>
	</section>
{/if}

<style>
	.player {
		position: fixed;
		left: 0;
		right: 0;
		bottom: calc(var(--tabbar-h) + var(--safe-bottom));
		display: grid;
		grid-template-columns: 1fr auto;
		grid-template-areas: 'info controls' 'seek seek';
		align-items: center;
		gap: 0 0.5rem;
		padding: 0.4rem calc(0.75rem + var(--safe-right)) 0.3rem calc(0.75rem + var(--safe-left));
		background: rgba(22, 26, 32, 0.96);
		backdrop-filter: blur(12px);
		border-top: 1px solid var(--line);
		z-index: 20;
	}

	.info {
		grid-area: info;
		min-width: 0;
	}

	.title,
	.artist {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.title {
		font-weight: 600;
	}

	.artist {
		font-size: 0.85rem;
	}

	.controls {
		grid-area: controls;
		display: flex;
		align-items: center;
	}

	.play {
		background: var(--text);
		color: var(--bg);
	}

	.play:hover {
		background: var(--text);
	}

	/* Shuffle and repeat show on every screen size: phones are the main way VaultEar is used. */
	.opt {
		color: var(--text-dim);
		position: relative;
	}

	.opt.on {
		color: var(--accent);
	}

	.one {
		position: absolute;
		font-size: 0.6rem;
		font-weight: 700;
		top: 8px;
		right: 8px;
	}

	.seek {
		grid-area: seek;
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.seek input {
		flex: 1;
		accent-color: var(--accent);
	}

	.time {
		font-size: 0.75rem;
		color: var(--text-dim);
		font-variant-numeric: tabular-nums;
		min-width: 2.5rem;
		text-align: center;
	}

	@media (min-width: 720px) {
		.player {
			bottom: 0;
			left: calc(220px + var(--safe-left));
			padding: 0.6rem calc(1.5rem + var(--safe-right)) calc(0.6rem + var(--safe-bottom)) 1.5rem;
		}
	}
</style>
