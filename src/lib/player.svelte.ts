import type { TrackView } from './types';

/** Global playback state. One <audio> element (in Player.svelte) reads from this. */
class PlayerState {
	queue = $state<TrackView[]>([]);
	index = $state(-1);
	playing = $state(false);
	shuffle = $state(false);
	repeat = $state<'off' | 'all' | 'one'>('off');
	/** Changes whenever a new playback starts, even for the same track. */
	playId = $state('');

	current = $derived(this.index >= 0 ? (this.queue[this.index] ?? null) : null);

	play(tracks: TrackView[], start = 0) {
		this.queue = [...tracks];
		this.index = start;
		this.#newPlayback();
	}

	toggle() {
		if (this.current) this.playing = !this.playing;
	}

	next(auto = false) {
		if (!this.queue.length) return;
		if (auto && this.repeat === 'one') return this.#newPlayback();
		if (this.shuffle && this.queue.length > 1) {
			let n = this.index;
			while (n === this.index) n = Math.floor(Math.random() * this.queue.length);
			this.index = n;
		} else if (this.index < this.queue.length - 1) {
			this.index++;
		} else if (this.repeat === 'all' || !auto) {
			this.index = 0;
		} else {
			this.playing = false;
			return;
		}
		this.#newPlayback();
	}

	previous() {
		if (!this.queue.length) return;
		this.index = this.index > 0 ? this.index - 1 : this.queue.length - 1;
		this.#newPlayback();
	}

	cycleRepeat() {
		this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
	}

	#newPlayback() {
		this.playId = crypto.randomUUID();
		this.playing = true;
	}
}

export const player = new PlayerState();
