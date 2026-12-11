// Play-order rules for the player queue. Pure, so they're unit tested without a browser.

export type Repeat = 'off' | 'all' | 'one';

/** A shuffled play order of queue indices that starts with `first`. Fisher–Yates on the rest. */
export function shuffledOrder(length: number, first: number, random = Math.random): number[] {
	const rest = [...Array(length).keys()].filter((i) => i !== first);
	for (let i = rest.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[rest[i], rest[j]] = [rest[j], rest[i]];
	}
	return first >= 0 && first < length ? [first, ...rest] : rest;
}

export interface Position {
	length: number;
	index: number;
	/** Shuffled play order, or null to play in list order. */
	order: number[] | null;
}

/**
 * The next track to play, or null to stop. `auto` is true when a track ended by itself:
 * then the end of the queue stops unless repeat is on, while a Next press always wraps.
 * A shuffled queue gets a fresh order when it wraps, avoiding an immediate repeat.
 */
export function stepForward(p: Position, repeat: Repeat, auto: boolean, random = Math.random): { index: number; order: number[] | null } | null {
	if (!p.length) return null;
	const order = p.order ?? [...Array(p.length).keys()];
	const pos = Math.max(0, order.indexOf(p.index));
	if (pos < order.length - 1) return { index: order[pos + 1], order: p.order };
	if (auto && repeat === 'off') return null;
	if (!p.order) return { index: 0, order: null };
	let fresh = shuffledOrder(p.length, Math.floor(random() * p.length), random);
	if (p.length > 1 && fresh[0] === p.index) fresh = [...fresh.slice(1), fresh[0]];
	return { index: fresh[0], order: fresh };
}

/** The previous track in play order, wrapping to the last one at the start. */
export function stepBack(p: Position): number | null {
	if (!p.length) return null;
	const order = p.order ?? [...Array(p.length).keys()];
	const pos = order.indexOf(p.index);
	return pos > 0 ? order[pos - 1] : order[order.length - 1];
}

/** True when the current track is the last one that will play with repeat off. */
export function isLastInOrder(p: Position): boolean {
	const order = p.order ?? [...Array(p.length).keys()];
	return order.indexOf(p.index) === order.length - 1;
}

/** Previous restarts the current track when it is past this point, like most players. */
export const RESTART_THRESHOLD_S = 3;
