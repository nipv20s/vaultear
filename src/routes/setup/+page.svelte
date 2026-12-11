<script lang="ts">
	import AccountForm from '#lib/components/AccountForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Set up · VaultEar</title></svelte:head>

<div class="auth-wrap">
	<div class="card">
		<h1 class="brand">Set up Vault<span>Ear</span></h1>
		{#if !data.configured}
			<p>Set <code>SETUP_TOKEN</code> in your environment, restart, then reload this page.</p>
		{:else}
			<p class="muted">Create the owner account. This page disables itself afterwards.</p>
			<AccountForm {form} submitLabel="Create owner account">
				{#snippet extra(errors)}
					<div class="field">
						<label for="setupToken">Setup token (from SETUP_TOKEN)</label>
						<input class="input" id="setupToken" name="setupToken" type="password" autocomplete="off" required />
						{#if errors.setupToken}<span class="error">{errors.setupToken}</span>{/if}
					</div>
				{/snippet}
			</AccountForm>
		{/if}
	</div>
</div>
