<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import Player from '#lib/components/Player.svelte';
	import SignOut from '#lib/components/SignOut.svelte';
	import { downloads } from '#lib/offline.svelte.ts';
	import type { SwMessage } from '#lib/offline-keys.ts';
	import { flushPlays } from '#lib/playsync.ts';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	const nav = $derived([
		{ href: '/', label: 'Library', icon: 'library' as const },
		{ href: '/playlists', label: 'Playlists', icon: 'playlist' as const },
		{ href: '/upload', label: 'Upload', icon: 'upload' as const },
		{ href: '/downloads', label: 'Downloads', icon: 'download' as const },
		...(data.user && data.user.role !== 'member'
			? [{ href: '/admin', label: 'Admin', icon: 'settings' as const }]
			: [])
	]);

	const active = (href: string) =>
		href === '/'
			? page.url.pathname === '/'
			: page.url.pathname.startsWith(href) || (href === '/playlists' && page.url.pathname.startsWith('/most-played'));

	let online = $state(true);

	onMount(() => {
		online = navigator.onLine;
		const up = () => {
			online = true;
			flushPlays();
		};
		const down = () => (online = false);
		addEventListener('online', up);
		addEventListener('offline', down);
		return () => {
			removeEventListener('online', up);
			removeEventListener('offline', down);
		};
	});

	// Once signed in: load downloads, send plays recorded offline, and let the
	// service worker cache the main pages so the app can start without a network.
	let started = false;
	$effect(() => {
		if (!data.user || started) return;
		started = true;
		downloads.init();
		flushPlays();
		navigator.serviceWorker?.ready.then((reg) => {
			const msg: SwMessage = { type: 'warm' };
			reg.active?.postMessage(msg);
		});
	});
</script>

<svelte:head>
	<title>VaultEar</title>
	<meta name="theme-color" content="#0d0f12" />
	<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
	<link rel="manifest" href="/manifest.webmanifest" />
	<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
	<meta name="mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
	<meta name="apple-mobile-web-app-title" content="VaultEar" />
</svelte:head>

{#if data.user}
	<div class="shell">
		<aside class="sidebar">
			<a class="brand logo" href="/">Vault<span>Ear</span></a>
			<nav aria-label="Main">
				{#each nav as item (item.href)}
					<a href={item.href} class:active={active(item.href)} aria-current={active(item.href) ? 'page' : undefined}>
						<Icon name={item.icon} size={22} />
						{item.label}
					</a>
				{/each}
			</nav>
			<div class="logout"><SignOut name={data.user.displayName} /></div>
		</aside>

		<header class="topbar">
			<a class="brand logo" href="/">Vault<span>Ear</span></a>
			<SignOut />
		</header>

		<main>
			{#if !online}
				<p class="offline" role="status">
					<Icon name="offline" size={18} /> You're offline. Downloaded tracks still play; plays sync when you reconnect.
				</p>
			{/if}
			{@render children()}
		</main>

		<Player />

		<nav class="tabbar" aria-label="Main">
			{#each nav as item (item.href)}
				<a href={item.href} class:active={active(item.href)} aria-current={active(item.href) ? 'page' : undefined}>
					<Icon name={item.icon} size={22} />
					<span>{item.label}</span>
				</a>
			{/each}
		</nav>
	</div>
{:else}
	{@render children()}
{/if}

<style>
	main {
		padding: 1rem 1rem calc(var(--tabbar-h) + var(--player-h) + var(--safe-bottom) + 1.5rem);
		max-width: 1100px;
	}

	.sidebar {
		display: none;
	}

	.topbar {
		position: sticky;
		top: 0;
		z-index: 25;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: calc(0.25rem + var(--safe-top)) 0.5rem 0.25rem 1rem;
		background: rgba(13, 15, 18, 0.92);
		backdrop-filter: blur(12px);
	}

	.topbar .logo {
		font-size: 1.2rem;
		color: var(--text);
	}

	.offline {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin: 0 0 1rem;
		padding: 0.6rem 0.8rem;
		border-radius: 10px;
		background: var(--bg-raised);
		color: var(--warn);
		font-size: 0.875rem;
	}

	.tabbar {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		height: calc(var(--tabbar-h) + var(--safe-bottom));
		padding: 0 var(--safe-right) var(--safe-bottom) var(--safe-left);
		display: flex;
		background: var(--bg);
		border-top: 1px solid var(--line);
		z-index: 30;
	}

	.tabbar a {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		font-size: 0.7rem;
		color: var(--text-dim);
	}

	.tabbar a.active {
		color: var(--text);
	}

	@media (min-width: 720px) {
		.shell {
			display: grid;
			grid-template-columns: 220px 1fr;
		}

		.sidebar {
			position: sticky;
			top: 0;
			height: 100dvh;
			display: flex;
			flex-direction: column;
			gap: 1.5rem;
			padding: calc(1.25rem + var(--safe-top)) 0.75rem calc(var(--player-h) + var(--safe-bottom) + 1rem);
			border-right: 1px solid var(--line);
		}

		.logo {
			font-size: 1.35rem;
			color: var(--text);
			padding: 0 0.75rem;
		}

		.sidebar nav {
			display: grid;
			gap: 0.25rem;
		}

		.sidebar nav a {
			display: flex;
			align-items: center;
			gap: 0.75rem;
			padding: 0.6rem 0.75rem;
			border-radius: 10px;
			color: var(--text-dim);
			font-weight: 600;
		}

		@media (hover: hover) {
			.sidebar nav a:hover {
				background: var(--bg-hover);
				color: var(--text);
			}
		}

		.sidebar nav a.active {
			background: var(--bg-raised);
			color: var(--text);
		}

		.logout {
			margin-top: auto;
			padding: 0 0.25rem 0 0.75rem;
		}

		.topbar {
			display: none;
		}

		main {
			padding: calc(2rem + var(--safe-top)) 2rem calc(var(--player-h) + var(--safe-bottom) + 2rem);
		}

		.tabbar {
			display: none;
		}
	}
</style>
