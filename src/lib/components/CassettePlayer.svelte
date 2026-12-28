<!--
	An album played in place, on its opened card, as a cassette tape. There is no
	play button: tap the tape to start and stop it, and drag it sideways to wind
	back and forth, right for forward, as on a seek bar. While it is stopped, a
	play mark sits in its window.

	The whole album is one side of tape, so winding runs on from one track into
	the next, and playing a track from the list spins the reels on the way to it.
	The reels are for looks, not a gauge: both stay fairly full wherever the music
	is, and so both turn at one slow speed.

	The music fades in and out with the motor, always at its own pitch: bending
	the pitch with the reels, as a real tape does, was jarring. On iOS, which
	allows no fade (see `Playback.canSetLevel`), the reels still ease up and down
	but the music simply starts and stops.

	Playback itself (resuming, the lock screen, track lengths) is the same as the
	full player's, from #lib/albums/playback, and remembers its place under the
	same key, so the card and `/music/[id]` pick up from each other.

	The tape is real, cut from footage of one playing in a Revox deck: a still of
	it, and over that a canvas where its two wheels turn. The wheels are one full
	turn of the filmed ones, so the light on them holds still as they go round.
	The footage's label was blanked out, and the album's name is written there.

	Everything is laid out in the still's own pixels, however large the card.
-->
<script lang="ts">
	import '@fontsource/covered-by-your-grace/latin-400.css';
	import '@fontsource/covered-by-your-grace/latin-ext-400.css';
	import { onMount, untrack } from 'svelte';
	import type { PublicAlbum } from '#lib/albums/types.ts';
	import { formatClock } from '#lib/albums/format.ts';
	import { Playback, SKIP_SECONDS } from '#lib/albums/playback.svelte.ts';
	import tape from '#lib/assets/cassette/tape.webp';
	import wheels from '#lib/assets/cassette/wheels.webp';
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

	// --- The tape's geometry, in the still's pixels ----------------------------------

	const W = 1008;
	const H = 626;
	/** The middle of the tape's window, where the play mark sits. */
	const MIDDLE = { x: 504, y: 281 };

	/** `wheels.webp` holds each wheel at evenly spaced points of one turn, the left
	 *  wheel's first, in square frames read across and then down. */
	const FRAME = 120;
	const FRAMES = 72;
	const SHEET_COLUMNS = 12;
	/** The canvas: just the strip of the still that the two wheels take up. */
	const STRIP = { x: 232, y: 221, width: 543, height: FRAME };
	/** Each wheel's frame in that strip, and the point in the frame it turns on
	 *  (not quite the middle, as the camera looked slightly down on it). */
	const WHEELS = [
		{ x: 0, pivotX: 60, pivotY: 53 },
		{ x: 423, pivotX: 60, pivotY: 54 }
	];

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

	/** How fast the reels turn when playing, in degrees a second: a turn every
	 *  eight seconds. A real one takes two or three, which looks frantic here. */
	const SPEED = 45;
	/** How fast the motor closes on its target speed, per second. Both are quick:
	 *  the reels weigh little, and a tap should be answered at once. */
	const SPIN_UP = 5;
	const WIND_DOWN = 5;
	/** The fraction of full speed at which a stopping tape counts as stopped: the
	 *  music is all but silent by then. */
	const STOPPED = 0.04;
	/** How fast the reels catch up with a jump to another place, per second, how
	 *  far they would turn for the whole tape, and the fastest they are seen to
	 *  turn while they do, in degrees and degrees a second. */
	const CATCH_UP = 5;
	const WHOLE_TAPE = 6000;
	const WHIR = 360;
	/** A jump shorter than this fraction of the tape is taken up without a whir. */
	const JUMP = 0.004;

	/** Both reels' turn so far, in degrees. Counterclockwise, so it runs down. */
	let angle = 0;
	/** The fraction of the tape the reels have caught up to. */
	let reeledTo = 0;

	let velocity = 0;
	/** Asked to stop: the music keeps playing, fading, while the motor
	 *  winds down, and pauses once it is silent. */
	let stopping = $state(false);
	const running = $derived(!playback.paused && !stopping);

	/** Turn both reels forward by some degrees (or back, if negative). */
	function turnReels(degrees: number) {
		angle = (angle - degrees) % 360;
	}

	/** Loudness for a motor speed, silent at rest and full at full speed. Squared,
	 *  because the ear hears gain on a roughly logarithmic scale: a linear ramp
	 *  would seem to jump to full almost at once and hang near silence at the end. */
	const levelFor = (v: number) => (v / SPEED) ** 2;

	let canvas: HTMLCanvasElement;
	/** The wheels' frames, once they are in. Until then the still shows the wheels
	 *  as they are at rest. */
	let sheet: HTMLImageElement | null = null;
	let drawnAngle: number | null = null;

	/** Draw both wheels at the angle they have turned to. In between two frames,
	 *  each is turned the rest of the way and one faded into the other, so they
	 *  move smoothly however slowly they go. */
	function drawWheels() {
		if (!sheet || angle === drawnAngle) return;
		const context = canvas.getContext('2d');
		if (!context) return;
		drawnAngle = angle;
		const apart = 360 / FRAMES;
		// Forward is counterclockwise, which is how the frames run.
		const at = (((-angle % 360) + 360) % 360) / apart;
		const first = Math.floor(at);
		const between = at - first;
		context.clearRect(0, 0, STRIP.width, STRIP.height);
		for (const [i, wheel] of WHEELS.entries()) {
			for (const [frame, past, alpha] of [
				[first, between, 1],
				[first + 1, between - 1, between]
			]) {
				const n = (frame % FRAMES) + i * FRAMES;
				context.save();
				context.globalAlpha = alpha;
				context.translate(wheel.x + wheel.pivotX, wheel.pivotY);
				context.rotate((-past * apart * Math.PI) / 180);
				context.drawImage(
					sheet,
					(n % SHEET_COLUMNS) * FRAME,
					Math.floor(n / SHEET_COLUMNS) * FRAME,
					FRAME,
					FRAME,
					-wheel.pivotX,
					-wheel.pivotY,
					FRAME,
					FRAME
				);
				context.restore();
			}
		}
	}

	/** Tap, Space, Enter: stop if playing, else start (or catch a tape that is
	 *  stopping and bring it back up). */
	function toggle() {
		if (running) {
			// With no fade to hear, winding down would be the music playing on
			// unchanged and then cutting: stop it now instead.
			if (playback.canSetLevel) stopping = true;
			else playback.pause();
			return;
		}
		stopping = false;
		if (!playback.paused) return;
		// Start from the motor's speed, so a tape still slowing picks up from there
		// rather than at full.
		playback.setLevel(levelFor(velocity));
		// Played out: rewind to the beginning rather than repeat the last track.
		if (isEnd(here)) playback.load(0, { autoplay: true });
		else playback.play();
	}

	// The reels turn with the motor, and the music's loudness rides on it.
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
				const behind = fractionAt(here) - reeledTo;
				if (Math.abs(behind) > JUMP) {
					const step = behind * (1 - Math.exp(-dt * CATCH_UP));
					reeledTo += step;
					// As many turns as that takes, up to what the eye can follow.
					turnReels(Math.max(-WHIR * dt, Math.min(WHIR * dt, step * WHOLE_TAPE)));
				} else {
					reeledTo += behind;
				}
				if (velocity !== 0) turnReels(velocity * dt);
			}
			// Also while paused: whatever starts it next (the lock screen, a track
			// in the list) then starts where the motor is and comes up from there.
			playback.setLevel(levelFor(velocity));
			drawWheels();
			if (stopping && velocity <= SPEED * STOPPED) {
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
	/** How far the reels turn in such a drag, in degrees. */
	const DEGREES_PER_WIDTH = 860;
	/** How far a press may stray, in CSS pixels, and still be a tap. */
	const TAP_SLOP = 8;

	let cassette: HTMLDivElement;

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
		widthPx = cassette.getBoundingClientRect().width || 1;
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
		reeledTo = fractionAt(after);
		turnReels(moved * DEGREES_PER_WIDTH);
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

	/** Where the label's ruled lines start and run out, and the writing has to. */
	const LINE = { from: 92, to: 930 };

	/** Squeeze handwriting that would run past the end of its line, as anyone does
	 *  on finding the title longer than the label. Measured again once the pen's
	 *  font is in, since the fallback's letters are wider. */
	function squeezed(node: SVGTextElement) {
		const room = LINE.to - LINE.from;
		const fit = () => {
			node.removeAttribute('textLength');
			if (node.getComputedTextLength() <= room) return;
			node.setAttribute('textLength', String(room));
			node.setAttribute('lengthAdjust', 'spacingAndGlyphs');
		};
		fit();
		document.fonts.ready.then(fit);
	}

	const labelTitle = $derived(
		album.title.length > 36 ? `${album.title.slice(0, 35).trimEnd()}…` : album.title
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
		// Already at the remembered place, rather than winding there on opening.
		reeledTo = fractionAt(here);
		const image = new Image();
		image.src = wheels;
		// If they never load, the still's own wheels stay, only without turning.
		image.decode().then(
			() => (sheet = image),
			() => {}
		);
		return stop;
	});
</script>

<svelte:window onkeydown={onKeydown} />

<div class="player flex min-h-0 flex-1 flex-col select-none">
	<!-- As wide as the card, unless that would crowd out the tracklist on a short
	     one: then as tall as its share allows. -->
	<div class="flex shrink-0 justify-center">
		<div
			bind:this={cassette}
			class="cassette relative w-[min(100cqw,60cqh*1008/626)]"
			style:aspect-ratio="{W} / {H}"
		>
			<img src={tape} alt="" width={W} height={H} draggable="false" class="block size-full" />
			<canvas
				bind:this={canvas}
				width={STRIP.width}
				height={STRIP.height}
				class="absolute"
				style:left="{(STRIP.x / W) * 100}%"
				style:top="{(STRIP.y / H) * 100}%"
				style:width="{(STRIP.width / W) * 100}%"
				style:height="{(STRIP.height / H) * 100}%"
			></canvas>
			<svg viewBox="0 0 {W} {H}" class="absolute inset-0 size-full">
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
					<!-- All of the tape answers a press, not only what is drawn here -->
					<rect width={W} height={H} fill="transparent" />
					<text {@attach squeezed} class="pen" x={LINE.from} y="136" font-size="62">
						{labelTitle}
					</text>
					{#if album.artist}
						<text {@attach squeezed} class="pen" x={LINE.from} y="181" font-size="42">
							{album.artist.length > 40 ? `${album.artist.slice(0, 39).trimEnd()}…` : album.artist}
						</text>
					{/if}

					<!-- Stopped: what a tap would do -->
					<g class="mark" class:shown={!running && !winding}>
						<circle
							cx={MIDDLE.x}
							cy={MIDDLE.y}
							r="58"
							fill="#ecd5a3"
							stroke="#14110c"
							stroke-width="6"
						/>
						<path
							d="M {MIDDLE.x - 18} {MIDDLE.y - 29} l 50 29 l -50 29 Z"
							fill="#d9481f"
							stroke="#d9481f"
							stroke-width="8"
							stroke-linejoin="round"
						/>
					</g>
				</g>
			</svg>
		</div>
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
	.cassette {
		/* The hand winds the tape; the page must not scroll or zoom under it. */
		touch-action: none;
		/* The shell's own corners. */
		border-radius: 1.6% / 2.576%;
		overflow: hidden;
		box-shadow: 0 1px 4px rgb(60 35 10 / 0.45);
		transition: transform 120ms ease-out;
	}
	.tape {
		cursor: pointer;
	}
	/* Gives under the finger, so a tap is felt before the music comes up. */
	.cassette:active {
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
	.pen {
		font-family: 'Covered By Your Grace', var(--font-friendly);
		fill: #27304f;
	}
</style>
