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
	status: 'queued' | 'running' | 'review' | 'done' | 'failed' | 'cancelled';
	progress: string | null;
	itemsTotal: number | null;
	itemsDone: number;
	attempts: number;
	error: string | null;
	trackId: string | null;
	/** Title of the imported track, once there is one. */
	title: string | null;
	/** The playlist it belongs to, when it came from one. */
	playlistId: string | null;
	playlistName: string | null;
	/** True for the job that read a playlist, false for the songs in it. */
	isPlaylist: boolean;
	createdAt: number;
	updatedAt: number;
}

/** One song of a playlist that was read, for the owner to pick from. */
export interface PlaylistEntryView {
	id: string;
	title: string;
	artist: string | null;
	durationMs: number | null;
	/** The same video is already in the library: added without downloading. */
	have: boolean;
	/** A track in the library that looks like the same song. */
	maybe: string | null;
}

export interface PlaylistReview {
	title: string;
	entries: PlaylistEntryView[];
	/** Songs the playlist has beyond the ones listed (over the limit, private or removed). */
	omitted: number;
}
