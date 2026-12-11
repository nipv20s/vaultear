<script lang="ts">
	import { enhance } from '$app/forms';
	import { downloads } from '#lib/offline.svelte.ts';
	import { player } from '#lib/player.svelte.ts';
	import { clearQueuedPlays, flushPlays } from '#lib/playsync.ts';
	import Icon from './Icon.svelte';

	let { name }: { name?: string } = $props();
</script>

<!-- Sign-out wipes this device: downloads, cached pages and queued plays belong to the account. -->
<form
	method="POST"
	action="/logout"
	class="signout"
	use:enhance={async () => {
		player.reset();
		await flushPlays();
		clearQueuedPlays();
		await downloads.clearAll();
		return async ({ update }) => update();
	}}
>
	{#if name}<span class="muted who">{name}</span>{/if}
	<button class="icon-btn" type="submit"><Icon name="logout" size={20} label="Sign out" /></button>
</form>

<style>
	.signout {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		min-width: 0;
	}

	.who {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
