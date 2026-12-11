<script lang="ts">
	import AccountForm from '#lib/components/AccountForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Join · VaultEar</title></svelte:head>

<div class="auth-wrap">
	<div class="card">
		<h1 class="brand">Join Vault<span>Ear</span></h1>
		<p class="muted">
			You've been invited as {data.role === 'admin' ? 'an admin' : 'a member'}. This link expires
			{new Date(data.expiresAt).toLocaleString()}.
		</p>
		<AccountForm {form} submitLabel="Create account" />
	</div>
</div>
