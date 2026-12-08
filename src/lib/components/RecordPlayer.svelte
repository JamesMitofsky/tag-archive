<!--
	An album played in place, on its opened card, as a record on a turntable.
	There is no play button. Tap the record to start and stop it; hold it and
	turn it to nudge back and forth through the music. The music rides on the
	platter: as the record spins up it speeds up from a low growl to pitch and
	fades in, and as it winds down it sags and fades out. On iOS, which allows
	neither smoothly (see `Playback.canSetLevel`), the record still spins up and
	down but the music simply starts and stops. The
	brighter rings in the grooves are the gaps between tracks, spaced by their
	lengths as on an LP.

	Playback itself (resuming, the lock screen, track lengths) is the same as the
	full player's, from #lib/albums/playback, and remembers its place under the
	same key, so the card and `/music/[id]` pick up from each other.

	The record is one SVG in a 100×100 box, so its grooves and label are laid
	out in the same units however large the card has grown.
-->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { PublicAlbum } from '#lib/albums/types.ts';
	import { formatClock } from '#lib/albums/format.ts';
	import { MIN_SPEED, Playback, SKIP_SECONDS } from '#lib/albums/playback.svelte.ts';
	import Equalizer from '#lib/components/Equalizer.svelte';

	let { album }: { album: PublicAlbum } = $props();

	// Read once, at mount: the card is remounted for each album it opens.
	const playback = untrack(
		() =>
			new Playback({
				tracks: album.tracks.map((t, i) => ({
					key: t.id,
					number: i + 1,
					title: t.title,
					url: t.url,
					duration: t.duration
				})),
				storageKey: `album:${album.id}:position`,
				title: album.title,
				artist: album.artist
			})
	);

	// --- The deck's geometry, in viewBox units -----------------------------------

	/** The record's center and radius. */
	const CX = 50;
	const CY = 50;
	const R = 47;
	/** The grooves the music is cut in: the outermost, where side A begins, and
	 *  the innermost, where it runs out before the label. */
	const R_OUT = 44;
	const R_IN = 19.5;
	const LABEL_R = 15.5;

	const toDeg = (rad: number) => (rad * 180) / Math.PI;

	// --- Where on the record the music is ----------------------------------------

	/** Every track's length, once all are known. */
	const lengths = $derived(
		playback.durations.every((d) => d != null && d > 0) ? (playback.durations as number[]) : null
	);
	const sideLength = $derived(lengths?.reduce((a, b) => a + b, 0) ?? 0);
	const trackLength = $derived(playback.duration || playback.durations[playback.index] || 0);

	const radiusAt = (fraction: number) => R_OUT - fraction * (R_OUT - R_IN);

	/** The brighter rings between tracks, where one ends and the next begins. */
	const trackGaps = $derived.by(() => {
		if (!lengths || sideLength <= 0) return [];
		const gaps: number[] = [];
		let sum = 0;
		for (const length of lengths.slice(0, -1)) {
			sum += length;
			gaps.push(radiusAt(sum / sideLength));
		}
		return gaps;
	});

	/** Fine grooves, evenly cut; only there to catch the light as it turns. */
	const GROOVES = Array.from({ length: 14 }, (_, i) => R_IN + 0.6 + (i * (R - 1.5 - R_IN)) / 13);

	// --- The platter -------------------------------------------------------------

	/** Top speed, in degrees a second: 20 revolutions a minute, slower than a
	 *  real 33⅓, which looks frantic at this size. */
	const SPEED = 120;
	/** One turn of the record by hand, in seconds of music: what one revolution
	 *  holds at full speed, so the music moves as fast as the grooves seem to. */
	const SECONDS_PER_TURN = 360 / SPEED;
	/** How fast the platter closes on its target speed, per second: a motor
	 *  that spins up briskly, and a heavy disc that coasts down. */
	const SPIN_UP = 3;
	const WIND_DOWN = 1.4;

	let angle = $state(0);
	let velocity = 0;
	/** Asked to stop: the music keeps playing, slowing and fading, while the
	 *  record winds down, and pauses once it reaches its slowest. */
	let stopping = $state(false);

	/** The music's speed for the platter's, as a fraction of normal. */
	const speedFor = (v: number) => v / SPEED;

	/** Loudness for a platter speed: silent at the slowest the music can play,
	 *  so the fade and the slowdown end together, and full at full speed.
	 *  Squared, because the ear hears gain on a roughly logarithmic scale: a
	 *  linear ramp would seem to jump to full almost at once and hang near
	 *  silence at the end. */
	const levelFor = (v: number) => Math.max(0, (speedFor(v) - MIN_SPEED) / (1 - MIN_SPEED)) ** 2;

	/** Tap, Space, Enter: wind down if playing, else start (or catch a record
	 *  that is winding down and bring it back up). */
	function toggle() {
		if (!playback.paused && !stopping) {
			// With neither a fade nor a slowdown to hear, winding down would be the
			// music playing on unchanged and then cutting: stop it now instead.
			if (playback.canSetSpeed) stopping = true;
			else playback.pause();
			return;
		}
		stopping = false;
		if (playback.paused) {
			// Start from where the platter is, so a record still coasting picks up
			// from there rather than at full.
			playback.setLevel(levelFor(velocity));
			playback.setSpeed(speedFor(velocity));
			playback.play();
		}
	}

	// The platter spins up like a motor and coasts down like a heavy disc, and
	// the music's speed and loudness ride on it.
	$effect(() => {
		let frame = 0;
		let last = performance.now();
		const tick = (now: number) => {
			const dt = Math.min(0.05, (now - last) / 1000);
			last = now;
			const target = !playback.paused && !stopping && !held ? SPEED : 0;
			const rate = target > velocity ? SPIN_UP : WIND_DOWN;
			velocity += (target - velocity) * (1 - Math.exp(-dt * rate));
			if (Math.abs(target - velocity) < 0.5) velocity = target;
			if (!held && velocity !== 0) angle = (angle + velocity * dt) % 360;
			// Also while paused: whatever starts it next (the lock screen, a track
			// in the list) then starts where the platter is and comes up from there.
			playback.setLevel(levelFor(velocity));
			playback.setSpeed(speedFor(velocity));
			if (stopping && speedFor(velocity) <= MIN_SPEED) {
				stopping = false;
				playback.pause();
			}
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);

		// A hidden tab gets no animation frames, so a spin-up or wind-down would
		// freeze where it is: finish it at once instead.
		const onVisibility = () => {
			if (!document.hidden) return;
			if (stopping) {
				stopping = false;
				playback.pause();
			} else if (!playback.paused) {
				velocity = SPEED;
				playback.setLevel(1);
				playback.setSpeed(1);
			}
		};
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			cancelAnimationFrame(frame);
			document.removeEventListener('visibilitychange', onVisibility);
		};
	});

	// --- Pointer handling ----------------------------------------------------------

	let svg: SVGSVGElement;

	/** A pointer's place in viewBox units, through whatever transforms the card
	 *  is under mid-flight. */
	function local(e: PointerEvent): { x: number; y: number } {
		const ctm = svg.getScreenCTM();
		if (!ctm) return { x: 0, y: 0 };
		const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
		return { x: p.x, y: p.y };
	}

	// The record, held by hand. A press that barely moves is a tap (handled as a
	// click, so iOS counts it as the gesture that may start audio); one that
	// turns the record stops the music under the hand and moves through it.
	let held = $state(false);
	let scratching = $state(false);
	let grabAngle = 0;
	let turned = $state(0);
	let wasPlaying = false;
	let suppressClick = false;
	let grabStart = { x: 0, y: 0 };

	function onRecordDown(e: PointerEvent) {
		if (!e.isPrimary || e.button !== 0) return;
		(e.currentTarget as Element).setPointerCapture(e.pointerId);
		const p = local(e);
		grabStart = p;
		grabAngle = toDeg(Math.atan2(p.y - CY, p.x - CX));
		turned = 0;
		held = true;
		scratching = false;
		// Whether a click follows a press that turned the record varies by
		// browser, so a stale flag must not swallow the next real tap.
		suppressClick = false;
		// A record caught while winding down was on its way to stopping.
		wasPlaying = !playback.paused && !stopping;
		stopping = false;
	}

	function onRecordMove(e: PointerEvent) {
		if (!held) return;
		const p = local(e);
		const a = toDeg(Math.atan2(p.y - CY, p.x - CX));
		// The short way round, so crossing ±180° doesn't read as a full turn.
		const delta = ((a - grabAngle + 540) % 360) - 180;
		grabAngle = a;
		turned += delta;
		angle = (angle + delta + 360) % 360;
		if (
			!scratching &&
			(Math.abs(turned) > 6 || Math.hypot(p.x - grabStart.x, p.y - grabStart.y) > 3)
		) {
			scratching = true;
			playback.pause();
		}
	}

	function onRecordUp() {
		if (!held) return;
		held = false;
		suppressClick = scratching;
		if (!scratching) return;
		scratching = false;
		playback.seekTo(playback.currentTime + (turned / 360) * SECONDS_PER_TURN);
		if (wasPlaying) playback.play();
	}

	function onRecordClick() {
		if (suppressClick) {
			suppressClick = false;
			return;
		}
		toggle();
	}

	// --- What it says underneath ---------------------------------------------------

	let everPlayed = $state(false);
	$effect(() => {
		if (!playback.paused) everPlayed = true;
	});

	const shownTime = $derived(
		scratching
			? Math.max(0, playback.currentTime + (turned / 360) * SECONDS_PER_TURN)
			: playback.currentTime
	);

	/** The paper label's color, steady per album: a golden-angle walk round the
	 *  hue wheel, so neighboring albums rarely share one. */
	const hue = $derived((album.id * 137.508) % 360);
	const labelTitle = $derived(
		album.title.length > 28 ? `${album.title.slice(0, 27).trimEnd()}…` : album.title
	);

	// --- Keyboard -------------------------------------------------------------------

	function onKeydown(e: KeyboardEvent) {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		const target = e.target as HTMLElement;
		if (target.closest('button, input, textarea, select, a, [contenteditable], [role="button"]')) {
			return;
		}
		if (e.key === ' ' || e.key === 'k') toggle();
		else if (e.key === 'ArrowLeft' || e.key === 'j') playback.skip(-SKIP_SECONDS);
		else if (e.key === 'ArrowRight' || e.key === 'l') playback.skip(SKIP_SECONDS);
		else return;
		e.preventDefault();
	}

	function onRecordKey(e: KeyboardEvent) {
		if (e.key !== 'Enter' && e.key !== ' ') return;
		e.preventDefault();
		toggle();
	}

	onMount(() => playback.start());
</script>

<svelte:window onkeydown={onKeydown} />

<div class="flex min-h-0 flex-1 flex-col select-none">
	<!-- The deck takes whatever height the card has left; the record is the
	     largest square that fits in it. -->
	<div class="deck relative min-h-[55%] flex-1 basis-0">
		<svg
			bind:this={svg}
			viewBox="0 0 100 100"
			class="absolute top-1/2 left-1/2 size-[min(100cqw,100cqh)] -translate-x-1/2 -translate-y-1/2 overflow-visible"
		>
			<defs>
				<radialGradient id="vinyl-{album.id}" cx="50%" cy="50%" r="50%">
					<stop offset="0%" stop-color="#2a2a2e" />
					<stop offset="70%" stop-color="#151518" />
					<stop offset="100%" stop-color="#0b0b0d" />
				</radialGradient>
				<!-- Light falling across the disc. It does not turn with the record, so
				     the glint holds still while the grooves run under it. -->
				<linearGradient id="sheen-{album.id}" x1="0" y1="0" x2="1" y2="1">
					<stop offset="0.18" stop-color="white" stop-opacity="0" />
					<stop offset="0.3" stop-color="white" stop-opacity="0.13" />
					<stop offset="0.4" stop-color="white" stop-opacity="0" />
					<stop offset="0.62" stop-color="white" stop-opacity="0" />
					<stop offset="0.72" stop-color="white" stop-opacity="0.08" />
					<stop offset="0.82" stop-color="white" stop-opacity="0" />
				</linearGradient>
				<!-- Room past the disc's own box for the blur to fade out in. -->
				<filter id="halo-{album.id}" x="-20%" y="-20%" width="140%" height="140%">
					<feGaussianBlur stdDeviation="1.6" />
				</filter>
				<path
					id="label-arc-{album.id}"
					d="M {CX - 11} {CY} a 11 11 0 1 1 22 0 a 11 11 0 1 1 -22 0"
					fill="none"
				/>
			</defs>

			<!-- The record, on a soft shadow spread evenly all round it rather than
			     cast to one side. -->
			<circle cx={CX} cy={CY} r={R} fill="black" opacity="0.3" filter="url(#halo-{album.id})" />
			<g
				role="button"
				tabindex="0"
				aria-label={playback.paused || stopping ? 'Play' : 'Pause'}
				class="record outline-none"
				class:grabbing={scratching}
				onpointerdown={onRecordDown}
				onpointermove={onRecordMove}
				onpointerup={onRecordUp}
				onpointercancel={onRecordUp}
				onclick={onRecordClick}
				onkeydown={onRecordKey}
			>
				<g transform="rotate({angle} {CX} {CY})">
					<circle cx={CX} cy={CY} r={R} fill="url(#vinyl-{album.id})" />
					{#each GROOVES as r (r)}
						<circle
							cx={CX}
							cy={CY}
							{r}
							fill="none"
							stroke="white"
							stroke-opacity="0.05"
							stroke-width="0.25"
						/>
					{/each}
					{#each trackGaps as r, i (i)}
						<circle
							cx={CX}
							cy={CY}
							{r}
							fill="none"
							stroke="white"
							stroke-opacity="0.16"
							stroke-width="0.45"
						/>
					{/each}
					<!-- The paper label -->
					<circle cx={CX} cy={CY} r={LABEL_R} fill="oklch(80% 0.11 {hue})" />
					<circle
						cx={CX}
						cy={CY}
						r={LABEL_R - 1}
						fill="none"
						stroke="oklch(45% 0.08 {hue})"
						stroke-opacity="0.35"
						stroke-width="0.2"
					/>
					<text class="label-text" fill="oklch(28% 0.05 {hue})" font-size="2.8">
						<textPath href="#label-arc-{album.id}" startOffset="25%" text-anchor="middle">
							{labelTitle}
						</textPath>
					</text>
					{#if album.artist}
						<text
							class="label-text"
							x={CX}
							y={CY + 6.6}
							text-anchor="middle"
							fill="oklch(35% 0.05 {hue})"
							font-size="2.1"
						>
							{album.artist.length > 22 ? `${album.artist.slice(0, 21)}…` : album.artist}
						</text>
					{/if}
				</g>
				<circle cx={CX} cy={CY} r={R} fill="url(#sheen-{album.id})" pointer-events="none" />
				<circle cx={CX} cy={CY} r="1.1" fill="white" />
			</g>
		</svg>
	</div>

	<!-- Now playing -->
	<div class="mt-2 flex shrink-0 items-baseline justify-between gap-3 text-gray-700">
		<p class="min-w-0 truncate font-medium">
			{playback.track?.title}
		</p>
		<p class="shrink-0 text-gray-500 tabular-nums">
			{formatClock(shownTime)}{#if trackLength}<span class="text-gray-400">
					{` / ${formatClock(trackLength)}`}
				</span>{/if}
		</p>
	</div>
	{#if playback.loadError}
		<p role="alert" class="mt-1 shrink-0 text-gray-600">
			This track could not be loaded. Check your connection, or try another.
		</p>
	{:else if !everPlayed}
		<p class="mt-1 shrink-0 font-friendly text-gray-400">
			Tap the record to play it, or hold it and turn to nudge.
		</p>
	{/if}

	<!-- The tracklist: tap one to play it. -->
	<ol class="mt-2 min-h-0 shrink overflow-y-auto border-t border-gray-200 pt-1.5">
		{#each playback.tracks as t, i (t.key)}
			{@const current = i === playback.index}
			<li>
				<button
					type="button"
					onclick={() => playback.load(i, { autoplay: true })}
					aria-current={current ? 'true' : undefined}
					class="flex w-full cursor-pointer touch-manipulation gap-1.5 rounded-sm py-0.5 text-left transition-colors hover:bg-gray-100 {current
						? 'font-medium text-gray-900'
						: ''}"
				>
					<span class="w-[2.5ch] shrink-0 text-right text-gray-400 tabular-nums">
						{#if current && !playback.paused}
							<Equalizer />
						{:else}
							{t.number}
						{/if}
					</span>
					<span class="min-w-0 flex-1 truncate">{t.title}</span>
					{#if playback.durations[i] != null}
						<span class="shrink-0 font-normal text-gray-400 tabular-nums">
							{formatClock(playback.durations[i])}
						</span>
					{/if}
				</button>
			</li>
		{/each}
	</ol>
</div>

<style>
	/* The record is sized against the deck's own box, both ways. */
	.deck {
		container-type: size;
	}
	svg {
		/* The hand turns the record; the page must not scroll or zoom under it. */
		touch-action: none;
	}
	.record {
		cursor: pointer;
	}
	.record.grabbing {
		cursor: grabbing;
	}
	.label-text {
		font-family: inherit;
		font-weight: 600;
		pointer-events: none;
	}
</style>
