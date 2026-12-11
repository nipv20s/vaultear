/** Cache names and URL keys shared by the app and the service worker. */
export const AUDIO_CACHE = 'vaultear-audio-v1';
export const PAGES_CACHE = 'vaultear-pages-v1';
export const SHELL_PREFIX = 'vaultear-shell-';

/** Downloaded audio lives at this fake same-origin URL; only the service worker answers it. */
export const audioKey = (trackId: string) => `/offline-audio/${trackId}`;
/** The TrackView JSON for a download, so the Downloads page works with no network. */
export const metaKey = (trackId: string) => `/offline-meta/${trackId}`;

/** Pages pre-cached after sign-in so the app opens offline. */
export const WARM_PAGES = ['/', '/downloads', '/playlists', '/most-played'];

export type SwMessage = { type: 'warm' } | { type: 'clear' };
