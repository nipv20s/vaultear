/** A track as sent to the browser. Never includes storage keys or hashes. */
export interface TrackView {
	id: string;
	title: string;
	artist: string | null;
	album: string | null;
	genre: string | null;
	year: number | null;
	durationMs: number | null;
	shared: boolean;
	isMine: boolean;
	ownerName: string;
	createdAt: number;
}

/** An import job as shown on the owner's Import page. */
export interface ImportJobView {
	id: string;
	plugin: string;
	pluginName: string;
	runs: 'worker' | 'server';
	source: string;
	status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
	progress: string | null;
	itemsTotal: number | null;
	itemsDone: number;
	attempts: number;
	error: string | null;
	trackId: string | null;
	/** Title of the imported track, once there is one. */
	title: string | null;
	createdAt: number;
	updatedAt: number;
}
