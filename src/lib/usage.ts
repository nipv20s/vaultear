// Pure helpers for the Admin page's Usage panel; the database totals live in #lib/server/usage.ts.

export function monthStartUtc(now: Date): Date {
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Share of a budget used, 0–100, or null with no budget. */
export function budgetPercent(used: number, budgetBytes: number | null): number | null {
	if (!budgetBytes || budgetBytes <= 0) return null;
	return Math.min(100, Math.round((used / budgetBytes) * 1000) / 10);
}
