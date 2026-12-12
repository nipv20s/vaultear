<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { parseImportUrl } from '#lib/importers.ts';
	import PlaylistPicker from '#lib/components/PlaylistPicker.svelte';
	import { plural } from '#lib/media.ts';
	import type { ImportJobView as JobView } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// Local copy of the job list, seeded once from the page load and then refreshed by polling.
	let jobs = $state<JobView[]>(untrack(() => data.jobs));
	let workersOnline = $state(untrack(() => data.workersOnline));
	let url = $state('');
	let busy = $state(false);
	let message = $state('');
	/** Server-run jobs this tab is currently stepping, so it never runs one twice. */
	const stepping = new Set<string>();

	const detected = $derived.by(() => {
		if (!url.trim()) return null;
		return parseImportUrl(url, data.enabled);
	});
	const needsWorker = $derived(data.plugins.some((p) => p.runs === 'worker'));
	const open = $derived(jobs.filter((j) => j.status === 'queued' || j.status === 'running'));
	/** Songs of one imported playlist are shown as a single card; everything else on its own. */
	type Group = { id: string; name: string; jobs: JobView[]; total: number; done: number };
	const groups = $derived.by(() => {
		const out = new Map<string, Group>();
		for (const j of jobs) {
			if (!j.playlistId) continue;
			const g = out.get(j.playlistId) ?? { id: j.playlistId, name: j.playlistName ?? 'Playlist', jobs: [], total: 0, done: 0 };
			// The job that read the playlist knows how many songs were already there.
			if (j.isPlaylist) g.done += j.itemsDone;
			else {
				g.jobs.unshift(j);
				if (j.status === 'done') g.done++;
			}
			out.set(g.id, g);
		}
		for (const g of out.values()) g.total = g.done + g.jobs.filter((j) => j.status !== 'done').length;
		return [...out.values()];
	});
	const singles = $derived(jobs.filter((j) => !j.playlistId));
	const count = (g: Group, ...s: JobView['status'][]) => g.jobs.filter((j) => s.includes(j.status)).length;

	const finished = $derived(jobs.some((j) => j.status === 'done' || j.status === 'failed' || j.status === 'cancelled'));

	async function api(path: string, method: string, body?: unknown) {
		const res = await fetch(path, {
			method,
			headers: { 'Content-Type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		const out = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(out?.message ?? 'Something went wrong');
		return out;
	}

	async function refresh() {
		try {
			const r = await api('/api/imports', 'GET');
			jobs = r.jobs;
			workersOnline = r.workersOnline;
		} catch {
			// Offline or signed out: keep showing the last list.
		}
		driveServerJobs();
	}

	/** Steps in-app imports one request at a time until they finish. */
	function driveServerJobs() {
		for (const j of jobs) {
			if (j.runs !== 'server' || (j.status !== 'queued' && j.status !== 'running') || stepping.has(j.id)) continue;
			stepping.add(j.id);
			(async () => {
				try {
					for (let guard = 0; guard < 200; guard++) {
						const next: JobView = await api(`/api/imports/${j.id}/run`, 'POST');
						jobs = jobs.map((x) => (x.id === next.id ? next : x));
						if (next.status !== 'queued' && next.status !== 'running') break;
					}
				} catch (e) {
					message = (e as Error).message;
				} finally {
					stepping.delete(j.id);
				}
			})();
		}
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		message = '';
		busy = true;
		try {
			const job: JobView = await api('/api/imports', 'POST', { url });
			jobs = [job, ...jobs.filter((j) => j.id !== job.id)];
			url = '';
			driveServerJobs();
		} catch (err) {
			message = (err as Error).message;
		} finally {
			busy = false;
		}
	}

	async function act(j: JobView, action: 'cancel' | 'retry') {
		message = '';
		try {
			await api(`/api/imports/${j.id}`, 'POST', { action });
		} catch (err) {
			message = (err as Error).message;
		}
		await refresh();
	}

	async function actGroup(g: Group, action: 'cancel' | 'retry') {
		message = '';
		try {
			await api(`/api/imports/playlist/${g.id}`, 'POST', { action });
		} catch (err) {
			message = (err as Error).message;
		}
		await refresh();
	}

	async function clearFinished() {
		message = '';
		try {
			await api('/api/imports', 'DELETE');
		} catch (err) {
			message = (err as Error).message;
		}
		await refresh();
	}

	onMount(() => {
		driveServerJobs();
		const timer = setInterval(() => {
			if (open.length && document.visibilityState === 'visible') refresh();
		}, 3000);
		return () => clearInterval(timer);
	});

	const STATUS: Record<JobView['status'], string> = {
		queued: 'Waiting',
		running: 'Working',
		review: 'Pick songs',
		done: 'Done',
		failed: 'Failed',
		cancelled: 'Cancelled'
	};
</script>

<svelte:head><title>Import · VaultEar</title></svelte:head>

<h1>Import</h1>

{#if !data.plugins.length}
	<div class="card">
		<p>No import plugins are turned on.</p>
		<a class="btn" href="/admin#plugins">Turn plugins on in Admin</a>
	</div>
{:else}
	<p class="disclaimer">{data.disclaimer}</p>

	<form class="card add" onsubmit={submit}>
		<label for="import-url">Paste a link</label>
		<div class="row">
			<input
				id="import-url"
				class="input"
				type="url"
				inputmode="url"
				autocomplete="off"
				placeholder={data.plugins[0].example}
				required
				bind:value={url}
			/>
			<button class="btn primary" disabled={busy || !detected || 'error' in detected}><Icon name="download" size={20} />Import</button>
		</div>
		<p class="muted hint" aria-live="polite">
			{#if detected && 'error' in detected}
				{detected.error}
			{:else if detected}
				{data.plugins.find((p) => p.id === detected.plugin)?.name}: {detected.label}
				{#if detected.playlistUrl}
					{@const list = detected.playlistUrl}
					<button type="button" class="link" onclick={() => (url = list)}>Import the whole playlist instead</button>
				{/if}
			{:else}
				Works with: {data.plugins.map((p) => p.name).join(', ')}
			{/if}
		</p>
		{#if needsWorker && workersOnline === 0}
			<p class="warn">No worker is online, so YouTube imports will wait until one connects. <a href="/admin#workers">Set up a worker</a>.</p>
		{/if}
	</form>
{/if}

{#if message}<p class="error" role="alert">{message}</p>{/if}

{#if jobs.length}
	<section aria-labelledby="jobs-h">
		<div class="head">
			<h2 id="jobs-h">Imports</h2>
			{#if finished}<button class="btn small" onclick={clearFinished}>Clear finished</button>{/if}
		</div>
		<ul class="jobs">
			{#each groups as g (g.id)}
				{@const waiting = count(g, 'queued', 'running')}
				{@const failed = g.jobs.filter((j) => j.status === 'failed')}
				{@const stopped = count(g, 'cancelled')}
				{@const now = g.jobs.find((j) => j.status === 'running')}
				<li class="card group">
					<div class="text">
						<span class="status" class:running={waiting > 0} class:done={!waiting}>{waiting ? 'Importing playlist' : 'Playlist'}</span>
						<strong>{g.name}</strong>
						<span class="muted" role="status">
							{g.done} of {plural(g.total, 'song')} ready{#if failed.length}{` · ${failed.length} failed`}{/if}{#if stopped}{` · ${stopped} cancelled`}{/if}
						</span>
						<progress max={g.total} value={g.done} aria-label="Songs ready"></progress>
						{#if now}<span class="muted">{now.title ?? now.source}{now.progress ? ` · ${now.progress}` : ''}</span>{/if}
						{#if failed.length}
							<details>
								<summary>What failed</summary>
								<ul class="failures">
									{#each failed as j (j.id)}<li>{j.title ?? j.source}: <span class="error-text">{j.error}</span></li>{/each}
								</ul>
							</details>
						{/if}
					</div>
					<div class="actions">
						<a class="btn small" href="/playlists/{g.id}">Open</a>
						{#if waiting}<button class="btn small" onclick={() => actGroup(g, 'cancel')}>Cancel</button>
						{:else if failed.length || stopped}<button class="btn small" onclick={() => actGroup(g, 'retry')}>Retry</button>{/if}
					</div>
				</li>
			{/each}
			{#each singles as j (j.id)}
				{#if j.status === 'review'}
					<li class="card picker"><PlaylistPicker id={j.id} onchange={refresh} oncancel={() => act(j, 'cancel')} /></li>
				{:else}
				<li class="card">
					<div class="text">
						<span class="status {j.status}">{STATUS[j.status]}</span>
						{#if j.title}<strong>{j.title}</strong>{/if}
						<span class="source" class:main={!j.title}>{j.source.replace(/^archive:/, 'archive.org/')}</span>
						<span class="muted">
							{j.pluginName}{#if j.itemsTotal && !j.isPlaylist}{` · ${j.itemsDone} of ${j.itemsTotal} files`}{/if}{#if j.progress}{` · ${j.progress}`}{/if}
						</span>
						{#if j.error}<span class="error-text">{j.error}</span>{/if}
					</div>
					<div class="actions">
						{#if j.status === 'queued' || j.status === 'running'}
							<button class="btn small" onclick={() => act(j, 'cancel')}>Cancel</button>
						{:else if j.status === 'failed' || j.status === 'cancelled'}
							<button class="btn small" onclick={() => act(j, 'retry')}>Retry</button>
						{:else if j.status === 'done'}
							<a class="btn small" href="/">Library</a>
						{/if}
					</div>
				</li>
				{/if}
			{/each}
		</ul>
	</section>
{/if}

<style>
	.disclaimer {
		border-left: 3px solid var(--accent);
		padding: 0.25rem 0 0.25rem 0.75rem;
		font-size: 0.9rem;
		color: var(--text-dim);
	}

	.add {
		display: grid;
		gap: 0.5rem;
		margin-bottom: 1.5rem;
	}

	.add label {
		font-weight: 600;
	}

	.row {
		display: flex;
		gap: 0.5rem;
	}

	.row .input {
		flex: 1;
		min-width: 0;
	}

	.hint {
		font-size: 0.85rem;
		margin: 0;
		overflow-wrap: anywhere;
	}

	.warn {
		margin: 0;
		font-size: 0.85rem;
		color: var(--warning, #e0b050);
	}

	.head {
		display: flex;
		margin-bottom: 0.6rem;
		justify-content: space-between;
		align-items: center;
	}

	.jobs {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.5rem;
	}

	.jobs li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
	}

	.text {
		min-width: 0;
		display: grid;
		gap: 0.1rem;
	}

	.source {
		overflow-wrap: anywhere;
		font-size: 0.8rem;
		color: var(--text-dim);
	}

	.source.main {
		font-size: 0.9rem;
		font-weight: 700;
		color: var(--text);
	}

	.text .muted {
		font-size: 0.85rem;
	}

	.status {
		font-size: 0.7rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--text-dim);
	}

	.status.running,
	.status.done {
		color: var(--accent);
	}

	.status.failed {
		color: var(--danger);
	}

	.error-text {
		color: var(--danger);
		font-size: 0.85rem;
	}

	.actions {
		flex: none;
		display: grid;
		gap: 0.4rem;
	}

	.jobs .picker {
		display: block;
	}

	.group .text {
		flex: 1;
	}

	progress {
		width: 100%;
		height: 0.4rem;
		accent-color: var(--accent);
	}

	details {
		font-size: 0.85rem;
	}

	.failures {
		margin: 0.3rem 0 0;
		padding-left: 1.1rem;
		overflow-wrap: anywhere;
	}

	.jobs .failures li {
		display: list-item;
	}

	.link {
		display: block;
		padding: 0.3rem 0;
		border: 0;
		background: none;
		color: var(--accent);
		font: inherit;
		font-weight: 600;
		text-align: left;
		cursor: pointer;
	}
</style>
