import { describe, expect, it } from 'vitest';
import { budgetPercent, monthStartUtc } from './usage.ts';

describe('monthStartUtc', () => {
	it('returns the first of the month at 00:00 UTC', () => {
		expect(monthStartUtc(new Date('2026-12-12T16:48:00Z')).toISOString()).toBe('2026-12-01T00:00:00.000Z');
	});
	it('uses the UTC month, not the local one, at a month boundary', () => {
		expect(monthStartUtc(new Date('2027-01-01T00:30:00Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z');
		expect(monthStartUtc(new Date('2026-12-31T23:59:59Z')).toISOString()).toBe('2026-12-01T00:00:00.000Z');
	});
});

describe('budgetPercent', () => {
	it('is null without a budget', () => {
		expect(budgetPercent(5, null)).toBeNull();
		expect(budgetPercent(5, 0)).toBeNull();
	});
	it('rounds to one decimal and caps at 100', () => {
		expect(budgetPercent(1, 3)).toBe(33.3);
		expect(budgetPercent(15, 10)).toBe(100);
		expect(budgetPercent(0, 10)).toBe(0);
	});
});
