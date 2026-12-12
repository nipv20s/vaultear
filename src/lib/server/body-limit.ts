/**
 * Largest request body outside /api/blob uploads. Forms and JSON calls are a few KB; capping them
 * before anything reads the body lets the server's own limit (BODY_SIZE_LIMIT) be large enough
 * for local-storage uploads without exposing every other route to huge bodies.
 */
export const MAX_BODY_BYTES = 1024 * 1024;

/**
 * True when a request's body is larger than `max`. A missing Content-Length is not an error:
 * Vercel and some proxies omit it, even for empty bodies. Those bodies are measured instead,
 * on a clone, stopping as soon as they pass the limit, so the route can still read the original.
 */
export async function bodyTooLarge(request: Request, max = MAX_BODY_BYTES): Promise<boolean> {
	if (!request.body) return false;
	const length = request.headers.get('content-length');
	if (length !== null) return !/^\d+$/.test(length) || Number(length) > max;

	const reader = request.clone().body!.getReader();
	let seen = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return false;
		seen += value.byteLength;
		if (seen > max) {
			// Not awaited: cancelling one half of a cloned body only settles once both halves are.
			reader.cancel().catch(() => {});
			return true;
		}
	}
}
