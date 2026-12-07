<script lang="ts">
	import InfoIcon from 'phosphor-svelte/lib/InfoIcon';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import {
		PROGRAM_AREAS,
		PROGRAM_AREA_DESCRIPTIONS,
		PROGRAM_AREA_META
	} from '#lib/programAreas.ts';

	// An info button beside the program-area picker that opens a near-fullscreen
	// modal saying what each area means, in the lookbook's words (see
	// PROGRAM_AREA_DESCRIPTIONS). Areas the lookbook doesn't describe are left out
	// rather than given made-up copy.
	const described = PROGRAM_AREAS.flatMap((area) => {
		const copy = PROGRAM_AREA_DESCRIPTIONS[area];
		return copy ? [{ area, ...copy, meta: PROGRAM_AREA_META[area] }] : [];
	});
</script>

<Dialog.Root>
	<Dialog.Trigger
		aria-label="What the program areas mean"
		class="inline-flex size-5 items-center justify-center rounded-full text-gray-500 transition hover:text-gray-800 focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none"
	>
		<InfoIcon size={16} weight="bold" />
	</Dialog.Trigger>
	<!-- Fills the screen bar a small margin. It rises and fades in on open, and
	     sinks and fades out on close: bits-ui keeps the content mounted until
	     the exit animation finishes, so closing animates too. -->
	<Dialog.Content
		overlayClass="duration-300"
		class="inset-3 flex w-auto max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden p-0 duration-300 ease-out sm:inset-6 sm:max-w-none data-open:slide-in-from-bottom-4 data-closed:slide-out-to-bottom-4"
	>
		<Dialog.Header class="border-b border-gray-200 px-5 py-4 pr-14 sm:px-8">
			<Dialog.Title class="text-lg font-semibold text-gray-900">Program areas</Dialog.Title>
		</Dialog.Header>
		<div class="flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-8">
			<ul class="mx-auto grid max-w-4xl gap-x-10 gap-y-8 lg:grid-cols-2">
				{#each described as { area, lead, body, meta } (area)}
					{@const Icon = meta.icon}
					<li>
						<p class="flex items-center gap-2 text-base font-semibold text-gray-900">
							<span class="inline-flex size-7 items-center justify-center rounded-md {meta.accent}">
								<Icon size={18} weight="fill" class="text-white" />
							</span>
							{area}
						</p>
						<p class="mt-2 text-[15px] leading-relaxed text-gray-700">
							<strong class="font-semibold text-gray-900">{lead}</strong>
							{body}
						</p>
					</li>
				{/each}
			</ul>
		</div>
	</Dialog.Content>
</Dialog.Root>
