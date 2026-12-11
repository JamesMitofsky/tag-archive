<script lang="ts">
	import { enhance } from '$app/forms';
	import BackButton from '#lib/components/BackButton.svelte';
	import SignOutIcon from 'phosphor-svelte/lib/SignOutIcon';
	import CircleNotchIcon from 'phosphor-svelte/lib/CircleNotchIcon';
	import TrayIcon from 'phosphor-svelte/lib/TrayIcon';
	import BroadcastIcon from 'phosphor-svelte/lib/BroadcastIcon';
	import AddressBookIcon from 'phosphor-svelte/lib/AddressBookIcon';
	import UserGearIcon from 'phosphor-svelte/lib/UserGearIcon';
	import KeyIcon from 'phosphor-svelte/lib/KeyIcon';
	import ScrollIcon from 'phosphor-svelte/lib/ScrollIcon';
	import PlusIcon from 'phosphor-svelte/lib/PlusIcon';
	import CaretRightIcon from 'phosphor-svelte/lib/CaretRightIcon';
	import type { Component } from 'svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let signingOut = $state(false);

	interface Control {
		href: string;
		icon: Component<{ size?: number; class?: string }>;
		label: string;
		badge?: number;
		/** A secondary action on the same row, drawn as an icon button. */
		add?: { href: string; label: string };
	}

	// Grouped by what they act on: the archive's content, who can get in, and
	// the code admins keep to.
	const groups: { label: string; controls: Control[] }[] = $derived([
		{
			label: 'Content',
			controls: [
				{
					href: '/keeper/settings/review',
					icon: TrayIcon,
					label: 'Review queue',
					badge: data.pendingTotal
				},
				{ href: '/keeper/live', icon: BroadcastIcon, label: 'Live feed' },
				{ href: '/keeper/contributors', icon: AddressBookIcon, label: 'Contributors' }
			]
		},
		{
			label: 'Access',
			controls: [
				{
					href: '/keeper/settings/accounts',
					icon: UserGearIcon,
					label: 'Accounts',
					add: { href: '/keeper/settings/create-user', label: 'New account' }
				},
				{ href: '/keeper/settings/keys', icon: KeyIcon, label: 'Unlock keys' }
			]
		},
		{
			label: 'Guidance',
			controls: [
				{ href: '/keeper/settings/code', icon: ScrollIcon, label: 'The Cloud Keeper’s Code' }
			]
		}
	]);
</script>

<svelte:head>
	<title>Admin</title>
</svelte:head>

<main class="relative min-h-dvh overflow-x-hidden px-4 py-8 sm:py-12">
	<div class="relative z-10 mx-auto w-full max-w-2xl">
		<header class="mb-8 flex items-start justify-between gap-4">
			<div>
				<h1 class="text-2xl font-semibold tracking-tight text-[#14120f]">Admin</h1>
				<BackButton class="mt-2" />
			</div>
			<form
				method="POST"
				action="?/signOut"
				use:enhance={() => {
					signingOut = true;
					return async ({ update }) => {
						await update();
						signingOut = false;
					};
				}}
			>
				<button
					type="submit"
					disabled={signingOut}
					aria-busy={signingOut}
					aria-label="Sign out"
					title="Sign out"
					class="inline-flex items-center justify-center rounded-full border border-white/40 bg-white/25 p-2 text-gray-700 shadow-sm backdrop-blur-md transition hover:bg-white/40 hover:text-gray-900 disabled:cursor-not-allowed disabled:opacity-50"
				>
					{#if signingOut}
						<CircleNotchIcon size={18} class="shrink-0 animate-spin" />
					{:else}
						<SignOutIcon size={18} />
					{/if}
				</button>
			</form>
		</header>

		<article class="rounded-sm bg-white/95 p-6 text-gray-900 shadow-xl ring-1 ring-black/5 sm:p-8">
			<p class="text-sm text-gray-600">{data.user.email}</p>

			{#each groups as group (group.label)}
				<section class="mt-6">
					<h2 class="mb-2 text-xs font-medium tracking-wide text-gray-500 uppercase">
						{group.label}
					</h2>
					<ul class="divide-y divide-gray-200 rounded-sm border border-gray-200">
						{#each group.controls as control (control.href)}
							<li class="flex items-stretch">
								<a
									href={control.href}
									class="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-sm text-gray-800 transition hover:bg-gray-50"
								>
									<control.icon size={18} class="shrink-0 text-gray-500" />
									<span class="flex-1">{control.label}</span>
									{#if control.badge}
										<span
											class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200"
										>
											{control.badge}
										</span>
									{/if}
									<CaretRightIcon size={16} class="shrink-0 text-gray-400" />
								</a>
								{#if control.add}
									<a
										href={control.add.href}
										aria-label={control.add.label}
										title={control.add.label}
										class="flex items-center border-l border-gray-200 px-4 text-gray-500 transition hover:bg-gray-50 hover:text-gray-900"
									>
										<PlusIcon size={16} />
									</a>
								{/if}
							</li>
						{/each}
					</ul>
				</section>
			{/each}
		</article>
	</div>
</main>
