import { describe, expect, it } from 'vitest';
import { isLastInOrder, shuffledOrder, stepBack, stepForward } from './queue.ts';

/** Deterministic stand-in for Math.random. */
const seq = (...values: number[]) => {
	let i = 0;
	return () => values[i++ % values.length];
};

describe('shuffledOrder', () => {
	it('starts with the chosen track and contains every track once', () => {
		const order = shuffledOrder(6, 3, seq(0.1, 0.7, 0.4, 0.9, 0.2));
		expect(order[0]).toBe(3);
		expect([...order].sort()).toEqual([0, 1, 2, 3, 4, 5]);
	});
	it('handles a single track', () => {
		expect(shuffledOrder(1, 0)).toEqual([0]);
	});
});

describe('stepForward in list order', () => {
	const at = (index: number) => ({ length: 3, index, order: null });
	it('moves to the next track', () => {
		expect(stepForward(at(0), 'off', true)).toEqual({ index: 1, order: null });
	});
	it('stops at the end when a track ends by itself with repeat off', () => {
		expect(stepForward(at(2), 'off', true)).toBeNull();
	});
	it('wraps at the end on a Next press, or with repeat all', () => {
		expect(stepForward(at(2), 'off', false)).toEqual({ index: 0, order: null });
		expect(stepForward(at(2), 'all', true)).toEqual({ index: 0, order: null });
	});
	it('does nothing for an empty queue', () => {
		expect(stepForward({ length: 0, index: -1, order: null }, 'all', false)).toBeNull();
	});
});

describe('stepForward when shuffled', () => {
	const order = [2, 0, 3, 1];
	it('follows the shuffled order, so no track repeats before all have played', () => {
		const played = [2];
		let p = { length: 4, index: 2, order: order as number[] | null };
		for (let i = 0; i < 3; i++) {
			const s = stepForward(p, 'off', true)!;
			played.push(s.index);
			p = { ...p, index: s.index, order: s.order };
		}
		expect(played).toEqual(order);
		expect(stepForward(p, 'off', true)).toBeNull();
	});
	it('reshuffles when it wraps, without repeating the track that just ended', () => {
		const s = stepForward({ length: 4, index: 1, order }, 'all', true, seq(0.3, 0, 0, 0))!;
		expect(s.order).toHaveLength(4);
		expect(s.index).not.toBe(1);
		expect([...s.order!].sort()).toEqual([0, 1, 2, 3]);
	});
});

describe('stepBack', () => {
	it('goes back in list order and wraps at the start', () => {
		expect(stepBack({ length: 3, index: 2, order: null })).toBe(1);
		expect(stepBack({ length: 3, index: 0, order: null })).toBe(2);
	});
	it('goes back through the shuffled order, to the track that actually played before', () => {
		expect(stepBack({ length: 4, index: 3, order: [2, 0, 3, 1] })).toBe(0);
	});
});

describe('isLastInOrder', () => {
	it('follows the play order', () => {
		expect(isLastInOrder({ length: 3, index: 2, order: null })).toBe(true);
		expect(isLastInOrder({ length: 4, index: 2, order: [2, 0, 3, 1] })).toBe(false);
		expect(isLastInOrder({ length: 4, index: 1, order: [2, 0, 3, 1] })).toBe(true);
	});
});
