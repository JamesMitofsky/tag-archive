<!--
	An album played in place, on its opened card, as a cassette tape. There is no
	play button: tap the tape to start and stop it, and drag it sideways to wind
	back and forth, right for forward, as on a seek bar. While it is stopped, a
	play mark sits in its window.

	The whole album is one side of tape, so its place in the album is how much is
	wound on each reel, and winding runs on from one track into the next. Playing
	a track from the list winds the reels to it. The brighter rings in the wound
	tape are the gaps between tracks, spaced by their lengths.

	The music rides on the motor: as the tape gets up to speed it rises to pitch
	and fades in, and as it stops it sags and fades out. On iOS, which allows
	neither smoothly (see `Playback.canSetLevel`), the reels still ease up and
	down but the music simply starts and stops.

	Playback itself (resuming, the lock screen, track lengths) is the same as the
	full player's, from #lib/albums/playback, and remembers its place under the
	same key, so the card and `/music/[id]` pick up from each other.

	The tape is one SVG in a 100×64 box, a real cassette's proportions, so its
	parts are laid out in the same units however large the card has grown.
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

	// --- The tape's geometry, in viewBox units -------------------------------------

	const W = 100;
	const H = 64;
	/** The reels' centers: the left feeds the tape, the right takes it up. */
	const LEFT = 28.75;
	const RIGHT = 71.25;
	const REEL_Y = 29.5;
	/** A reel's radius with no tape on it, and with all of it. */
	const R_EMPTY = 7.6;
	const R_FULL = 25;
	/** The window in the label that the reels show through. */
	const WINDOW = { x: 17, y: 20, width: 66, height: 19 };

	/** A reel's radius with this fraction of the tape on it. Its area, not its
	 *  radius, is what grows evenly with the tape. */
	const radiusFor = (wound: number) =>
		Math.sqrt(R_EMPTY ** 2 + wound * (R_FULL ** 2 - R_EMPTY ** 2));

	// --- Where on the tape the music is ----------------------------------------------

	/** Every track's length, once all are known. */
	const lengths = $derived(
		playback.durations.every((d) => d != null && d > 0) ? (playback.durations as number[]) : null
	);
	/** Where each track starts, in seconds from the start of the tape. */
	const starts = $derived.by(() => {
		if (!lengths) return null;
		let sum = 0;
		return lengths.map((length) => (sum += length) - length);
	});
	const sideLength = $derived(lengths?.reduce((a, b) => a + b, 0) ?? 0);

	type Place = { index: number; time: number };

	/** How far through the tape a place is, 0–1. Until every length is known, the
	 *  tracks are taken to be equally long. */
	function fractionAt({ index, time }: Place): number {
		if (starts) return Math.min(1, (starts[index] + time) / sideLength);
		const length = playback.durations[index];
		const within = length ? Math.min(1, time / length) : 0;
		return (index + within) / Math.max(1, playback.tracks.length);
	}

	/** The place some seconds on from another (or back, if negative), running
	 *  across tracks once their lengths are known and within this one until then. */
	function placeFrom({ index, time }: Place, seconds: number): Place {
		if (!starts || !lengths) {
			const end = playback.durations[index] ?? Infinity;
			return { index, time: Math.min(end, Math.max(0, time + seconds)) };
		}
		const at = Math.min(sideLength, Math.max(0, starts[index] + time + seconds));
		let i = lengths.length - 1;
		while (i > 0 && starts[i] > at) i--;
		return { index: i, time: at - starts[i] };
	}

	/** Whether a place is the very end of the tape, with nothing left to play. */
	function isEnd({ index, time }: Place): boolean {
		const length = playback.durations[index];
		return index === playback.tracks.length - 1 && !!length && time >= length - 0.25;
	}

	const here = $derived<Place>({ index: playback.index, time: playback.currentTime });

	/** Where the gaps between tracks fall, as fractions of the tape. */
	const trackGaps = $derived(starts?.slice(1).map((start) => start / sideLength) ?? []);

	/** Move to a place, playing on from there or not. */
	function goTo(place: Place, playOn: boolean) {
		const autoplay = playOn && !isEnd(place);
		// Until the file's metadata is in, a seek has nothing to land on, so load
		// the track afresh at that place instead.
		if (place.index !== playback.index || !playback.duration) {
			playback.load(place.index, { at: place.time, autoplay });
			return;
		}
		playback.seekTo(place.time);
		if (autoplay) playback.play();
		else playback.pause();
	}

	// --- The motor -------------------------------------------------------------------

	/** Tape speed when playing, in viewBox units a second. A real one passes
	 *  almost half the cassette's width a second, which looks frantic here. */
	const SPEED = 26;
	/** How fast the motor closes on its target speed, per second. Both are quick:
	 *  the reels weigh little, and a tap should be answered at once. */
	const SPIN_UP = 7;
	const WIND_DOWN = 4.5;
	/** How fast the reels catch up with a jump to another place, per second, and
	 *  the most tape that is seen to pass a second while they do. */
	const CATCH_UP = 5;
	const WHIR = 200;
	/** A jump shorter than this fraction of the tape is taken up without a whir. */
	const JUMP = 0.004;

	/** The reels' turns so far, in degrees, and the fraction wound onto the right. */
	let leftAngle = $state(0);
	let rightAngle = $state(0);
	let wound = $state(0);
	const leftRadius = $derived(radiusFor(1 - wound));
	const rightRadius = $derived(radiusFor(wound));

	let velocity = 0;
	/** Asked to stop: the music keeps playing, slowing and fading, while the
	 *  motor winds down, and pauses once it reaches its slowest. */
	let stopping = $state(false);
	const running = $derived(!playback.paused && !stopping);

	/** Pass a length of tape from the left reel to the right (or back, if
	 *  negative). Both turn counterclockwise, the emptier one faster. */
	function passTape(length: number) {
		const turn = (radius: number) => ((length / radius) * 180) / Math.PI;
		leftAngle = (leftAngle - turn(leftRadius)) % 360;
		rightAngle = (rightAngle - turn(rightRadius)) % 360;
	}

	/** The music's speed for the motor's, as a fraction of normal. */
	const speedFor = (v: number) => v / SPEED;

	/** Loudness for a motor speed: silent at the slowest the music can play,
	 *  so the fade and the slowdown end together, and full at full speed.
	 *  Squared, because the ear hears gain on a roughly logarithmic scale: a
	 *  linear ramp would seem to jump to full almost at once and hang near
	 *  silence at the end. */
	const levelFor = (v: number) => Math.max(0, (speedFor(v) - MIN_SPEED) / (1 - MIN_SPEED)) ** 2;

	/** Tap, Space, Enter: stop if playing, else start (or catch a tape that is
	 *  stopping and bring it back up). */
	function toggle() {
		if (running) {
			// With neither a fade nor a slowdown to hear, winding down would be the
			// music playing on unchanged and then cutting: stop it now instead.
			if (playback.canSetSpeed) stopping = true;
			else playback.pause();
			return;
		}
		stopping = false;
		if (!playback.paused) return;
		// Start from the motor's speed, so a tape still slowing picks up from there
		// rather than at full.
		playback.setLevel(levelFor(velocity));
		playback.setSpeed(speedFor(velocity));
		// Played out: rewind to the beginning rather than repeat the last track.
		if (isEnd(here)) playback.load(0, { autoplay: true });
		else playback.play();
	}

	// The reels turn with the motor, and the music's speed and loudness ride on it.
	$effect(() => {
		let frame = 0;
		let last = performance.now();
		const tick = (now: number) => {
			const dt = Math.min(0.05, (now - last) / 1000);
			last = now;
			const target = running && !winding ? SPEED : 0;
			const rate = target > velocity ? SPIN_UP : WIND_DOWN;
			velocity += (target - velocity) * (1 - Math.exp(-dt * rate));
			if (Math.abs(target - velocity) < 0.1) velocity = target;
			if (!winding) {
				const behind = fractionAt(here) - wound;
				if (Math.abs(behind) > JUMP) {
					const step = behind * (1 - Math.exp(-dt * CATCH_UP));
					wound += step;
					// As much tape as that takes, up to what the eye can follow.
					passTape(Math.max(-WHIR * dt, Math.min(WHIR * dt, step * 2000)));
				} else {
					wound += behind;
				}
				if (velocity !== 0) passTape(velocity * dt);
			}
			// Also while paused: whatever starts it next (the lock screen, a track
			// in the list) then starts where the motor is and comes up from there.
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

	// --- Winding by hand -------------------------------------------------------------

	/** Seconds of music in a drag across the cassette's whole width. */
	const SECONDS_PER_WIDTH = 90;
	/** How much further the tape is seen to pass than the finger moves. */
	const GEARING = 3;
	/** How far a press may stray, in CSS pixels, and still be a tap. */
	const TAP_SLOP = 8;

	let svg: SVGSVGElement;

	// A press that barely moves is a tap (handled as a click, so iOS counts it as
	// the gesture that may start audio); one that moves sideways stops the music
	// and winds, and the music picks up where the tape is let go.
	let winding = $state(false);
	let held = false;
	let pressed = { x: 0, y: 0 };
	let lastX = 0;
	let widthPx = 1;
	let windFrom: Place = { index: 0, time: 0 };
	let windSeconds = $state(0);
	let wasPlaying = false;
	let suppressClick = false;

	const windTarget = $derived(winding ? placeFrom(windFrom, windSeconds) : here);

	function onTapeDown(e: PointerEvent) {
		if (!e.isPrimary || e.button !== 0) return;
		(e.currentTarget as Element).setPointerCapture(e.pointerId);
		pressed = { x: e.clientX, y: e.clientY };
		widthPx = svg.getBoundingClientRect().width || 1;
		held = true;
		// Whether a click follows a press that moved varies by browser, so a stale
		// flag must not swallow the next real tap.
		suppressClick = false;
	}

	function onTapeMove(e: PointerEvent) {
		if (!held) return;
		if (!winding) {
			const dx = Math.abs(e.clientX - pressed.x);
			const dy = Math.abs(e.clientY - pressed.y);
			if (Math.max(dx, dy) <= TAP_SLOP) return;
			// No longer a tap, whichever way it went.
			suppressClick = true;
			if (dx <= TAP_SLOP) return;
			// Wind from here on, so the slop isn't made up in one jump.
			lastX = e.clientX;
			windFrom = here;
			windSeconds = 0;
			// A tape caught while stopping was on its way to being paused.
			wasPlaying = running;
			stopping = false;
			winding = true;
			playback.pause();
			return;
		}
		const moved = (e.clientX - lastX) / widthPx;
		lastX = e.clientX;
		const before = windTarget;
		windSeconds += moved * SECONDS_PER_WIDTH;
		const after = windTarget;
		// At either end the tape is taut: the reels stop turning, and turning back
		// takes hold at once instead of first undoing the overshoot.
		if (after.index === before.index && after.time === before.time) {
			windSeconds -= moved * SECONDS_PER_WIDTH;
			return;
		}
		wound = fractionAt(after);
		passTape(moved * W * GEARING);
	}

	function onTapeUp() {
		held = false;
		if (!winding) return;
		const target = windTarget;
		winding = false;
		goTo(target, wasPlaying);
	}

	function onTapeClick() {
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

	/** What is read out: where the music is, or where the tape is being wound to. */
	const shownTrack = $derived(playback.tracks[windTarget.index]);
	const shownLength = $derived(
		(windTarget.index === playback.index && playback.duration) ||
			playback.durations[windTarget.index] ||
			0
	);

	/** The paper label's color, steady per album: a golden-angle walk round the
	 *  hue wheel, so neighboring albums rarely share one. */
	const hue = $derived((album.id * 137.508) % 360);
	const labelTitle = $derived(
		album.title.length > 30 ? `${album.title.slice(0, 29).trimEnd()}…` : album.title
	);

	// --- Keyboard -------------------------------------------------------------------

	function onKeydown(e: KeyboardEvent) {
		if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
		const target = e.target as HTMLElement;
		if (target.closest('input, textarea, select, [contenteditable]')) return;
		if (e.key === ' ' || e.key === 'k') {
			// Space presses whatever control has the focus.
			if (e.key === ' ' && target.closest('button, a, [role="button"]')) return;
			if (!e.repeat) toggle();
		} else if (e.key === 'ArrowLeft' || e.key === 'j') {
			goTo(placeFrom(here, -SKIP_SECONDS), running);
		} else if (e.key === 'ArrowRight' || e.key === 'l') {
			goTo(placeFrom(here, SKIP_SECONDS), running);
		} else return;
		e.preventDefault();
	}

	function onTapeKey(e: KeyboardEvent) {
		if (e.key !== 'Enter' && e.key !== ' ') return;
		e.preventDefault();
		if (!e.repeat) toggle();
	}

	onMount(() => {
		const stop = playback.start();
		// Already wound to the remembered place, rather than winding there on opening.
		wound = fractionAt(here);
		return stop;
	});
</script>

<svelte:window onkeydown={onKeydown} />

<div class="player flex min-h-0 flex-1 flex-col select-none">
	<!-- As wide as the card, unless that would crowd out the tracklist on a short
	     one: then as tall as its share allows. -->
	<div class="flex max-h-[60%] min-h-0 shrink-0 justify-center">
		<svg
			bind:this={svg}
			viewBox="0 0 {W} {H}"
			class="block aspect-[100/64] max-h-full w-full overflow-visible"
		>
			<defs>
				<linearGradient id="shell-{album.id}" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stop-color="#3b3b41" />
					<stop offset="1" stop-color="#232327" />
				</linearGradient>
				<!-- Light falling across the window. It does not move with the reels, so
				     the glint holds still while they turn under it. -->
				<linearGradient id="glint-{album.id}" x1="0" y1="0" x2="1" y2="0.6">
					<stop offset="0.12" stop-color="white" stop-opacity="0" />
					<stop offset="0.24" stop-color="white" stop-opacity="0.16" />
					<stop offset="0.34" stop-color="white" stop-opacity="0" />
					<stop offset="0.66" stop-color="white" stop-opacity="0" />
					<stop offset="0.76" stop-color="white" stop-opacity="0.09" />
					<stop offset="0.86" stop-color="white" stop-opacity="0" />
				</linearGradient>
				<clipPath id="window-{album.id}">
					<rect {...WINDOW} rx="3" />
				</clipPath>
				<clipPath id="label-{album.id}">
					<rect x="6" y="5" width="88" height="42" rx="2" />
				</clipPath>
			</defs>

			<g
				role="button"
				tabindex="0"
				aria-label={running ? 'Pause' : 'Play'}
				class="tape outline-none"
				class:winding
				onpointerdown={onTapeDown}
				onpointermove={onTapeMove}
				onpointerup={onTapeUp}
				onpointercancel={onTapeUp}
				onclick={onTapeClick}
				onkeydown={onTapeKey}
			>
				<!-- The shell, its screws, and the raised foot the heads reach into -->
				<rect width={W} height={H} rx="3.5" fill="url(#shell-{album.id})" />
				<rect
					x="0.4"
					y="0.4"
					width={W - 0.8}
					height={H - 0.8}
					rx="3.1"
					fill="none"
					stroke="white"
					stroke-opacity="0.14"
					stroke-width="0.4"
				/>
				{#each [[3.2, 3.2], [96.8, 3.2], [3.2, 60.8], [96.8, 60.8]] as [x, y] (`${x} ${y}`)}
					<circle cx={x} cy={y} r="1.1" fill="#131316" />
				{/each}
				<path d="M 20 {H} L 23 51 H 77 L 80 {H} Z" fill="white" fill-opacity="0.07" />
				{#each [31, 40, 60, 69] as x (x)}
					<circle cx={x} cy="58.5" r={x === 31 || x === 69 ? 1.9 : 1.4} fill="#131316" />
				{/each}

				<!-- The paper label -->
				<g clip-path="url(#label-{album.id})">
					<rect x="6" y="5" width="88" height="42" fill="oklch(95% 0.025 {hue})" />
					<rect x="6" y="41" width="88" height="2" fill="oklch(80% 0.11 {hue})" />
					<rect x="6" y="43" width="88" height="4" fill="oklch(68% 0.13 {hue})" />
				</g>
				<text
					class="label-text font-friendly"
					x="10"
					y={album.artist ? 11.8 : 14.2}
					fill="oklch(28% 0.05 {hue})"
					font-size="4.8"
				>
					{labelTitle}
				</text>
				{#if album.artist}
					<text
						class="label-text font-friendly"
						x="10"
						y="16.9"
						fill="oklch(45% 0.05 {hue})"
						font-size="3.4"
					>
						{album.artist.length > 40 ? `${album.artist.slice(0, 39).trimEnd()}…` : album.artist}
					</text>
				{/if}

				<!-- The window, and the reels behind it -->
				<g clip-path="url(#window-{album.id})">
					<rect {...WINDOW} fill="#8d8781" />
					{@render reel(LEFT, leftRadius, leftAngle, (gap) => (gap > wound ? 1 - gap : null))}
					{@render reel(RIGHT, rightRadius, rightAngle, (gap) => (gap < wound ? gap : null))}
					<rect {...WINDOW} fill="url(#glint-{album.id})" />
				</g>
				<rect
					{...WINDOW}
					rx="3"
					fill="none"
					stroke="black"
					stroke-opacity="0.45"
					stroke-width="0.6"
				/>

				<!-- Stopped: what a tap would do -->
				<g class="mark" class:shown={!running && !winding}>
					<circle cx={W / 2} cy={REEL_Y} r="6.6" fill="white" />
					<path
						d="M 48 {REEL_Y - 3.2} L 53.4 {REEL_Y} L 48 {REEL_Y + 3.2} Z"
						fill="#232327"
						stroke="#232327"
						stroke-width="0.8"
						stroke-linejoin="round"
					/>
				</g>
			</g>
		</svg>
	</div>

	<!-- Now playing -->
	<div class="mt-2 flex shrink-0 items-baseline justify-between gap-3 text-gray-700">
		<p class="min-w-0 truncate font-medium">
			{shownTrack?.title}
		</p>
		<p class="shrink-0 text-gray-500 tabular-nums">
			{formatClock(windTarget.time)}{#if shownLength}<span class="text-gray-400">
					{` / ${formatClock(shownLength)}`}
				</span>{/if}
		</p>
	</div>
	{#if playback.loadError}
		<p role="alert" class="mt-1 shrink-0 text-gray-600">
			This track could not be loaded. Check your connection, or try another.
		</p>
	{:else}
		<!-- Keeps its line once played, so the tracklist doesn't jump under a finger. -->
		<p class="hint mt-1 shrink-0 font-friendly text-gray-400" class:invisible={everPlayed}>
			Tap the tape to play, or drag it to wind.
		</p>
	{/if}

	<!-- The tracklist: tap one to play it. -->
	<ol class="mt-2 min-h-0 flex-1 overflow-y-auto border-t border-gray-200 pt-1.5">
		{#each playback.tracks as t, i (t.key)}
			{@const current = i === windTarget.index}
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

{#snippet reel(cx: number, r: number, angle: number, ringAt: (gap: number) => number | null)}
	<circle {cx} cy={REEL_Y} {r} fill="#3a2a22" />
	{#each trackGaps as gap, i (i)}
		{@const ring = ringAt(gap)}
		{#if ring != null}
			<circle
				{cx}
				cy={REEL_Y}
				r={radiusFor(ring)}
				fill="none"
				stroke="white"
				stroke-opacity="0.22"
				stroke-width="0.35"
			/>
		{/if}
	{/each}
	<g transform="rotate({angle} {cx} {REEL_Y})">
		<circle {cx} cy={REEL_Y} r={R_EMPTY} fill="#f1eee8" />
		<circle {cx} cy={REEL_Y} r="5" fill="#232327" />
		{#each [0, 60, 120, 180, 240, 300] as turn (turn)}
			<rect
				x={cx - 0.7}
				y={REEL_Y - 5.2}
				width="1.4"
				height="2.2"
				fill="#f1eee8"
				transform="rotate({turn} {cx} {REEL_Y})"
			/>
		{/each}
	</g>
{/snippet}

<style>
	.player {
		container-type: size;
	}
	/* A phone on its side: the tracklist needs the line more, and the play mark on
	   the tape says enough. */
	@container (height < 180px) {
		.hint {
			display: none;
		}
	}
	svg {
		/* The hand winds the tape; the page must not scroll or zoom under it. */
		touch-action: none;
		filter: drop-shadow(0 1px 3px rgb(0 0 0 / 0.3));
	}
	.tape {
		cursor: pointer;
		transform-origin: center;
		transform-box: fill-box;
		transition: transform 120ms ease-out;
	}
	/* Gives under the finger, so a tap is felt before the music comes up. */
	.tape:active {
		transform: scale(0.985);
	}
	.tape.winding {
		cursor: grabbing;
	}
	.mark {
		opacity: 0;
		transition: opacity 160ms ease-out;
	}
	.mark.shown {
		opacity: 0.94;
	}
	.label-text {
		font-weight: 600;
		pointer-events: none;
	}
</style>
