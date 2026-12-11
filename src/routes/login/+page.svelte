<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);
</script>

<svelte:head><title>Sign in · VaultEar</title></svelte:head>

<div class="auth-wrap">
	<div class="card">
		<h1 class="brand">Vault<span>Ear</span></h1>
		{#if data.needsSetup}
			<p class="muted">No account exists yet. <a href="/setup">Set up this VaultEar</a> to create the owner account.</p>
		{:else}
			<p class="muted">Sign in to your private music vault.</p>
			<form
				method="POST"
				use:enhance={() => {
					busy = true;
					return async ({ update }) => {
						await update();
						busy = false;
					};
				}}
			>
				<div class="field">
					<label for="email">Email</label>
					<input class="input" id="email" name="email" type="email" autocomplete="username" required value={form?.email ?? ''} />
				</div>
				<div class="field">
					<label for="password">Password</label>
					<input class="input" id="password" name="password" type="password" autocomplete="current-password" required />
				</div>
				{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
				<button class="btn primary" style="width:100%" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
			</form>
			<p class="muted" style="font-size:.85rem;margin-top:1rem">VaultEar is invite-only. Ask the owner for an invite link.</p>
		{/if}
	</div>
</div>
