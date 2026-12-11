import { isLastInOrder, shuffledOrder, stepBack, stepForward, type Repeat } from './queue.ts';
import type { TrackView } from './types';

/** Global playback state. One <audio> element (in Player.svelte) reads from this. */
class PlayerState {
	queue = $state<TrackView[]>([]);
	index = $state(-1);
	playing = $state(false);
	shuffle = $state(false);
	repeat = $state<Repeat>('off');
	/** Changes whenever a new playback starts, even for the same track. */
	playId = $state('');
	/** Shuffled play order of queue indices while shuffle is on; null plays in list order. */
	#order: number[] | null = null;

	current = $derived(this.index >= 0 ? (this.queue[this.index] ?? null) : null);

	get #position() {
		return { length: this.queue.length, index: this.index, order: this.#order };
	}

	/** True when the current track is the last that will play with repeat off. */
	get atEnd() {
		return isLastInOrder(this.#position);
	}

	play(tracks: TrackView[], start = 0) {
		this.queue = [...tracks];
		this.index = start;
		this.#order = this.shuffle ? shuffledOrder(tracks.length, start) : null;
		this.#newPlayback();
	}

	toggle() {
		if (this.current) this.playing = !this.playing;
	}

	/** Turning shuffle on keeps the current track and shuffles the rest after it. */
	setShuffle(on: boolean) {
		this.shuffle = on;
		this.#order = on && this.queue.length ? shuffledOrder(this.queue.length, Math.max(0, this.index)) : null;
	}

	next(auto = false) {
		if (!this.queue.length) return;
		if (auto && this.repeat === 'one') return this.#newPlayback();
		const step = stepForward(this.#position, this.repeat, auto);
		if (!step) {
			this.playing = false;
			return;
		}
		this.index = step.index;
		this.#order = step.order;
		this.#newPlayback();
	}

	previous() {
		const index = stepBack(this.#position);
		if (index === null) return;
		this.index = index;
		this.#newPlayback();
	}

	/** Stops playback and empties the queue, e.g. on sign-out. */
	reset() {
		this.playing = false;
		this.queue = [];
		this.index = -1;
		this.#order = null;
	}

	/** Drops a deleted track from the queue. Playback stops if it was the one playing. */
	forget(trackId: string) {
		const gone = this.queue.findIndex((t) => t.id === trackId);
		if (gone < 0) return;
		if (gone === this.index) return this.reset();
		this.queue = this.queue.filter((_, i) => i !== gone);
		if (gone < this.index) this.index--;
		this.#order = this.#order?.filter((i) => i !== gone).map((i) => (i > gone ? i - 1 : i)) ?? null;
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
