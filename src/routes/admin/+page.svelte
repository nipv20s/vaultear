<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { formatBytes } from '#lib/media.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let copied = $state(false);

	const isOwner = $derived(data.me.role === 'owner');
	const canManage = (m: (typeof data.members)[number]) =>
		m.role !== 'owner' && m.id !== data.me.id && (isOwner || m.role === 'member');

	async function copy(text: string) {
		await navigator.clipboard.writeText(text);
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}

	const confirmSubmit = (msg: string) => (e: SubmitEvent) => {
		if (!confirm(msg)) e.preventDefault();
	};

	const when = (ms: number) => new Date(ms).toLocaleString();

	/** "2 min ago" style, for worker heartbeats. */
	function ago(ms: number | null) {
		if (!ms) return 'never';
		const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
		if (s < 90) return 'just now';
		if (s < 3600) return `${Math.round(s / 60)} min ago`;
		if (s < 86400) return `${Math.round(s / 3600)} h ago`;
		return new Date(ms).toLocaleDateString();
	}
	const online = (ms: number | null) => ms !== null && Date.now() - ms < 2 * 60_000;
	const workerList = (json: string) => {
		try {
			return (JSON.parse(json) as string[]).join(', ') || 'none';
		} catch {
			return 'none';
		}
	};
</script>

<svelte:head><title>Admin · VaultEar</title></svelte:head>

<h1>Admin</h1>

{#if form && 'message' in form && form.message}<p class="error" role="alert">{form.message}</p>{/if}

<section class="card block">
	<h2>Invite someone</h2>
	<p class="muted">{data.seats} of {data.maxMembers} seats free. Links are single-use and expire after 48 hours.</p>
	<form method="POST" action="?/invite" use:enhance class="row">
		{#if isOwner}
			<select class="input narrow" name="role" aria-label="Role">
				<option value="member">Member</option>
				<option value="admin">Admin</option>
			</select>
		{:else}
			<input type="hidden" name="role" value="member" />
		{/if}
		<button class="btn primary" disabled={data.seats === 0}>Create invite link</button>
	</form>
	{#if form && 'inviteUrl' in form && form.inviteUrl}
		<div class="invite">
			<p>Send this link to your friend. It is shown only once.</p>
			<code>{form.inviteUrl}</code>
			<button class="btn small" type="button" onclick={() => copy(form.inviteUrl!)}>{copied ? 'Copied' : 'Copy link'}</button>
		</div>
	{/if}

	{#if data.invites.length}
		<h3>Open invites</h3>
		<table class="simple">
			<thead><tr><th>Role</th><th>Expires</th><th></th></tr></thead>
			<tbody>
				{#each data.invites as inv (inv.id)}
					<tr>
						<td>{inv.role}</td>
						<td>{when(inv.expiresAt)}</td>
						<td>
							<form method="POST" action="?/revokeInvite" use:enhance>
								<input type="hidden" name="id" value={inv.id} />
								<button class="btn small danger">Revoke</button>
							</form>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</section>

<section class="card block">
	<h2>People</h2>
	<div class="scroll">
		<table class="simple">
			<thead><tr><th>Name</th><th>Role</th><th>Storage</th><th>Status</th><th></th></tr></thead>
			<tbody>
				{#each data.members as m (m.id)}
					<tr>
						<td>
							<div>{m.displayName}{m.id === data.me.id ? ' (you)' : ''}</div>
							<div class="muted small">{m.email}</div>
						</td>
						<td>{m.role}</td>
						<td class="small">{formatBytes(m.usedBytes)}{m.quotaBytes !== null ? ` / ${formatBytes(m.quotaBytes)}` : ''}</td>
						<td><span class="badge" class:ok={m.status === 'active'} class:warn={m.status !== 'active'}>{m.status}</span></td>
						<td class="actions">
							{#if canManage(m)}
								<form method="POST" action="?/suspend" use:enhance>
									<input type="hidden" name="id" value={m.id} />
									<button class="btn small">{m.status === 'active' ? 'Suspend' : 'Reactivate'}</button>
								</form>
								<form method="POST" action="?/revokeSessions" use:enhance>
									<input type="hidden" name="id" value={m.id} />
									<button class="btn small">Sign out everywhere</button>
								</form>
								<form
									method="POST"
									action="?/remove"
									use:enhance
									onsubmit={confirmSubmit(`Remove ${m.displayName}? Their account and every track they uploaded will be deleted.`)}
								>
									<input type="hidden" name="id" value={m.id} />
									<button class="btn small danger">Remove</button>
								</form>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

{#if isOwner}
	<section class="card block">
		<h2>Lock mode</h2>
		<p class="muted">
			{data.locked
				? 'Locked: only you can use VaultEar right now.'
				: 'Lock VaultEar to pause access for everyone except you. Nothing is deleted.'}
		</p>
		<form method="POST" action="?/lock" use:enhance>
			<button class="btn" class:primary={data.locked}>{data.locked ? 'Unlock VaultEar' : 'Lock VaultEar'}</button>
		</form>
	</section>

	<section class="card block" id="plugins">
		<h2>Import plugins</h2>
		<p class="muted">Off by default. When on, only you can use them, from the <a href="/import">Import</a> page.</p>
		<p class="disclaimer">{data.disclaimer}</p>
		<ul class="plugins">
			{#each data.plugins as p (p.id)}
				<li>
					<div>
						<strong>{p.name}</strong>
						<span class="tag">{p.runs === 'worker' ? 'Needs a worker' : 'Runs in the app'}</span>
						<p class="muted">{p.description}</p>
					</div>
					<form method="POST" action="?/plugin" use:enhance class="toggle">
						<input type="hidden" name="id" value={p.id} />
						<input type="hidden" name="on" value={p.on ? '0' : '1'} />
						{#if !p.on}
							<label class="accept"><input type="checkbox" name="accept" value="1" required /> I accept responsibility</label>
						{/if}
						<button class="btn small" class:primary={!p.on}>{p.on ? 'Turn off' : 'Turn on'}</button>
					</form>
				</li>
			{/each}
		</ul>
	</section>

	<section class="card block" id="workers">
		<h2>Workers</h2>
		<p class="muted">
			A worker is a small program on a computer you control (your PC, a home server) that runs plugins the app can't, like
			yt-dlp. Each worker gets its own token, which can only take import jobs and upload their results.
		</p>
		{#if form && 'workerToken' in form && form.workerToken}
			<div class="token" role="status">
				<p><strong>Token for {form.workerName}.</strong> Copy it now: it is not shown again.</p>
				<code>{form.workerToken}</code>
				<button class="btn small" type="button" onclick={() => copy(form.workerToken!)}>{copied ? 'Copied' : 'Copy token'}</button>
				<p class="muted">Start the worker with:</p>
				<pre>VAULTEAR_URL={page.url.origin} VAULTEAR_WORKER_TOKEN=&lt;token&gt; node worker/vaultear-worker.mjs</pre>
			</div>
		{/if}
		{#if data.workers.length}
			<ul class="workers">
				{#each data.workers as w (w.id)}
					<li>
						<span class="dot" class:on={online(w.lastSeenAt)} aria-hidden="true"></span>
						<div>
							<strong>{w.name}</strong>
							<span class="muted">
								{online(w.lastSeenAt) ? 'Online' : `Last seen ${ago(w.lastSeenAt)}`} · plugins: {workerList(w.plugins)}{w.version
									? ` · ${w.version}`
									: ''}
							</span>
						</div>
						<form method="POST" action="?/revokeWorker" use:enhance onsubmit={confirmSubmit(`Revoke ${w.name}? It stops working at its next poll.`)}>
							<input type="hidden" name="id" value={w.id} />
							<button class="btn small danger">Revoke</button>
						</form>
					</li>
				{/each}
			</ul>
		{/if}
		<form method="POST" action="?/createWorker" use:enhance class="row">
			<label class="sr-only" for="worker-name">Worker name</label>
			<input id="worker-name" class="input" name="name" placeholder="Worker name, e.g. Home PC" maxlength="60" required />
			<button class="btn">Create worker token</button>
		</form>
	</section>
{/if}

<section class="card block">
	<h2>Recent activity</h2>
	<div class="scroll">
		<table class="simple">
			<thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
			<tbody>
				{#each data.log as entry, i (i)}
					<tr>
						<td class="small">{when(entry.createdAt)}</td>
						<td>{entry.actor ?? '—'}</td>
						<td><code>{entry.action}</code></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

<style>
	.block {
		margin-bottom: 1.25rem;
	}

	.row {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.narrow {
		width: auto;
	}

	.invite {
		margin-top: 1rem;
		padding: 0.9rem;
		border-radius: 10px;
		background: var(--bg);
		display: grid;
		gap: 0.6rem;
		justify-items: start;
	}

	.invite p {
		margin: 0;
	}

	.invite code {
		word-break: break-all;
		font-size: 0.85rem;
	}

	h3 {
		margin-top: 1.25rem;
		font-size: 1rem;
	}

	.scroll {
		overflow-x: auto;
	}

	.actions {
		display: flex;
		gap: 0.35rem;
		flex-wrap: wrap;
	}

	.small {
		font-size: 0.8rem;
	}

	.disclaimer {
		border-left: 3px solid var(--accent);
		padding: 0.25rem 0 0.25rem 0.75rem;
		font-size: 0.9rem;
	}

	.plugins,
	.workers {
		list-style: none;
		margin: 0 0 1rem;
		padding: 0;
		display: grid;
		gap: 0.75rem;
	}

	.plugins li,
	.workers li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.plugins p {
		margin: 0.25rem 0 0;
		font-size: 0.85rem;
	}

	.tag {
		font-size: 0.7rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--text-dim);
		margin-left: 0.4rem;
	}

	.toggle {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
	}

	.accept {
		font-size: 0.85rem;
		display: flex;
		gap: 0.35rem;
		align-items: center;
	}

	.workers li > div {
		flex: 1;
		min-width: 0;
		display: grid;
	}

	.workers .muted {
		font-size: 0.85rem;
	}

	.dot {
		width: 0.6rem;
		height: 0.6rem;
		border-radius: 50%;
		background: var(--text-dim);
		flex: none;
	}

	.dot.on {
		background: var(--accent);
	}

	.token {
		margin-bottom: 1rem;
		overflow-wrap: anywhere;
	}

	.token pre {
		white-space: pre-wrap;
		word-break: break-all;
		font-size: 0.8rem;
		background: var(--bg);
		padding: 0.6rem;
		border-radius: 8px;
	}
</style>
