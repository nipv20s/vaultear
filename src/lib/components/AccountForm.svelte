<script lang="ts">
	import { enhance } from '$app/forms';
	import type { Snippet } from 'svelte';

	let {
		form,
		submitLabel,
		extra
	}: {
		form: { email?: string; displayName?: string; errors?: Record<string, string>; message?: string } | null | undefined;
		submitLabel: string;
		extra?: Snippet<[Record<string, string>]>;
	} = $props();

	let busy = $state(false);
	const errors = $derived(form?.errors ?? {});
</script>

<form
	method="POST"
	use:enhance={() => {
		busy = true;
		return async ({ update }) => {
			await update({ reset: false });
			busy = false;
		};
	}}
>
	{@render extra?.(errors)}
	<div class="field">
		<label for="displayName">Your name</label>
		<input class="input" id="displayName" name="displayName" autocomplete="nickname" required maxlength="60" value={form?.displayName ?? ''} />
		{#if errors.displayName}<span class="error">{errors.displayName}</span>{/if}
	</div>
	<div class="field">
		<label for="email">Email</label>
		<input class="input" id="email" name="email" type="email" autocomplete="username" required value={form?.email ?? ''} />
		{#if errors.email}<span class="error">{errors.email}</span>{/if}
	</div>
	<div class="field">
		<label for="password">Password (12+ characters)</label>
		<input class="input" id="password" name="password" type="password" autocomplete="new-password" required minlength="12" maxlength="256" />
		{#if errors.password}<span class="error">{errors.password}</span>{/if}
	</div>
	{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
	<button class="btn primary" style="width:100%" disabled={busy}>{busy ? 'Working…' : submitLabel}</button>
</form>
