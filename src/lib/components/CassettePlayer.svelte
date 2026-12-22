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

	It is a tape from the seventies, much played: a warm plastic shell, a yellowed
	paper label with a band of stripes, and the title written on in felt-tip.

	The tape is one SVG in a 100×64 box, a real cassette's proportions, so its
	parts are laid out in the same units however large the card has grown.
-->
<script lang="ts">
	import '@fontsource/covered-by-your-grace/latin-400.css';
	import '@fontsource/covered-by-your-grace/latin-ext-400.css';
	import { onMount, untrack } from 'svelte';
	import type { PublicAlbum } from '#lib/albums/types.ts';
	import { formatClock } from '#lib/albums/format.ts';
	import { MIN_SPEED, Playback, SKIP_SECONDS } from '#lib/albums/playback.svelte.ts';
	import paper from '#lib/assets/cassette/paper.webp';
	import plastic from '#lib/assets/cassette/plastic.webp';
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

	/** The shell's screws, each left at whatever turn it was tightened to. */
	const SCREWS = [
		[3.6, 3.6, 25],
		[96.4, 3.6, -50],
		[3.6, 60.4, 80],
		[96.4, 60.4, 10]
	];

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

	/** The makes of tape: a shell, light to dark, and the label's stripes. */
	const MAKES = [
		{ shell: ['#dccba3', '#bfa878'], stripes: ['#efb443', '#e3832f', '#c2472b', '#6d3024'] },
		{ shell: ['#5e4635', '#3f2d22'], stripes: ['#e2c15a', '#a9a443', '#6f7d3a', '#434a2a'] },
		{ shell: ['#d5c6a6', '#b6a27c'], stripes: ['#ecb951', '#d8763a', '#3f8a80', '#24525a'] },
		{ shell: ['#4d4038', '#322824'], stripes: ['#eeb04a', '#dd6a2d', '#ad3527', '#5f2a2b'] },
		{ shell: ['#cdb68e', '#a98f66'], stripes: ['#f0c661', '#e58145', '#a34a3c', '#3d5a6c'] }
	];
	/** Steady per album, and never the same for two added one after the other. */
	const make = $derived(MAKES[album.id % MAKES.length]);

	/** Where the ruled lines run out, and the writing has to. */
	const LINE = { from: 18, to: 91 };

	/** Squeeze handwriting that would run past the end of its line, as anyone does
	 *  on finding the title longer than the label. Measured again once the pen's
	 *  font is in, since the fallback's letters are wider. */
	function squeezed(node: SVGTextElement) {
		const room = LINE.to - LINE.from - 1;
		const fit = () => {
			node.removeAttribute('textLength');
			if (node.getComputedTextLength() <= room) return;
			node.setAttribute('textLength', String(room));
			node.setAttribute('lengthAdjust', 'spacingAndGlyphs');
		};
		fit();
		document.fonts.ready.then(fit);
	}

	/** How long the tape is, as blank ones were sold: C60, C90. */
	const tapeLength = $derived(sideLength ? `C${Math.max(1, Math.round(sideLength / 60))}` : null);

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
		// Already wound to the remembered place, rather than winding there on opening.
		wound = fractionAt(here);
		return stop;
	});
</script>

<svelte:window onkeydown={onKeydown} />

<div class="player flex min-h-0 flex-1 flex-col select-none">
	<!-- As wide as the card, unless that would crowd out the tracklist on a short
	     one: then as tall as its share allows. -->
	<div class="flex shrink-0 justify-center">
		<svg
			bind:this={svg}
			viewBox="0 0 {W} {H}"
			class="block aspect-[100/64] w-[min(100cqw,60cqh*100/64)] overflow-visible"
		>
			<defs>
				<linearGradient id="shell-{album.id}" x1="0" y1="0" x2="0.25" y2="1">
					<stop offset="0" stop-color={make.shell[0]} />
					<stop offset="1" stop-color={make.shell[1]} />
				</linearGradient>
				<!-- Paper yellows from its edges in. -->
				<radialGradient id="age-{album.id}" cx="48%" cy="45%" r="68%">
					<stop offset="0.5" stop-color="#9a6a2c" stop-opacity="0" />
					<stop offset="1" stop-color="#9a6a2c" stop-opacity="0.34" />
				</radialGradient>
				<!-- Light and shadow alone, so the one tile textures any color of shell. -->
				<pattern id="plastic-{album.id}" width="32" height="32" patternUnits="userSpaceOnUse">
					<image href={plastic} width="32" height="32" />
				</pattern>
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
					<rect {...WINDOW} rx="2" />
				</clipPath>
				<clipPath id="label-{album.id}">
					<rect x="6" y="5" width="88" height="42" rx="1.2" />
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
				<!-- The shell: a molded edge, ridges to grip, and the raised foot the heads
				     reach into -->
				<rect width={W} height={H} rx="3" fill="url(#shell-{album.id})" />
				<rect width={W} height={H} rx="3" fill="url(#plastic-{album.id})" />
				<rect
					x="0.5"
					y="0.5"
					width={W - 1}
					height={H - 1}
					rx="2.6"
					fill="none"
					stroke="#fff4d6"
					stroke-opacity="0.35"
					stroke-width="0.5"
				/>
				<rect
					x="1.4"
					y="1.4"
					width={W - 2.8}
					height={H - 2.8}
					rx="2"
					fill="none"
					stroke="#2a1a0e"
					stroke-opacity="0.22"
					stroke-width="0.35"
				/>
				{#each [51.5, 53, 54.5, 56, 57.5] as y (y)}
					<path
						d="M 7 {y} H 18.5 M 81.5 {y} H 93"
						stroke="#2a1a0e"
						stroke-opacity="0.28"
						stroke-width="0.5"
						stroke-linecap="round"
					/>
				{/each}
				<!-- The foot is polished where the rest is pebbled -->
				<path d="M 20.5 {H} L 23 51 H 77 L 79.5 {H} Z" fill="url(#shell-{album.id})" />
				<path
					d="M 20.5 {H} L 23 51 H 77 L 79.5 {H} Z"
					fill="#fff4d6"
					fill-opacity="0.12"
					stroke="#2a1a0e"
					stroke-opacity="0.3"
					stroke-width="0.4"
				/>
				{#each [31, 40, 60, 69] as x (x)}
					<circle cx={x} cy="58.2" r={x === 31 || x === 69 ? 1.9 : 1.3} fill="#1d130c" />
				{/each}
				{#each SCREWS as [x, y, turn] (`${x} ${y}`)}
					<g transform="translate({x} {y}) rotate({turn})">
						<circle
							r="1.25"
							fill="#8f7c62"
							stroke="#2a1a0e"
							stroke-opacity="0.6"
							stroke-width="0.3"
						/>
						<path d="M -0.8 0 H 0.8" stroke="#2a1a0e" stroke-width="0.35" />
					</g>
				{/each}
				<!-- Scuffs, from years in a glove box -->
				<path
					d="M 84 62 l 7 -2.4 M 86.5 62.4 l 3.5 -1.1 M 4 49.6 l 4.5 0.7 M 26 2.6 l 9 0.5 M 95.6 22 l 1.4 6"
					stroke="#fff4d6"
					stroke-opacity="0.35"
					stroke-width="0.25"
					stroke-linecap="round"
				/>

				<!-- The paper label, stuck on by hand and so not quite straight -->
				<g transform="rotate(-0.4 50 26)">
					<rect x="5.8" y="5.2" width="88.5" height="42.3" rx="1.3" fill="#2a1a0e" opacity="0.35" />
					<g clip-path="url(#label-{album.id})">
						<rect x="6" y="5" width="88" height="42" fill="#f1e3bf" />
						{#each make.stripes as color, i (color)}
							<rect x="6" y={22.5 + i * 3.5} width="88" height="3.5" fill={color} />
						{/each}
						<image href={paper} x="6" y="5" width="88" height="42" preserveAspectRatio="none" />
						<rect x="6" y="5" width="88" height="42" fill="url(#age-{album.id})" />
					</g>
					<path
						d="M {LINE.from} 12.5 H {LINE.to} M {LINE.from} 17.8 H {LINE.to}"
						stroke="#8a6a45"
						stroke-opacity="0.5"
						stroke-width="0.2"
					/>
					<rect x="9" y="8" width="6.4" height="7.6" rx="0.8" fill={make.stripes[2]} />
					<text class="print" x="12.2" y="13.9" text-anchor="middle" fill="#f1e3bf" font-size="6">
						A
					</text>
					<text {@attach squeezed} class="pen" x={LINE.from + 0.5} y="11.8" font-size="6.8">
						{labelTitle}
					</text>
					{#if album.artist}
						<text {@attach squeezed} class="pen" x={LINE.from + 0.5} y="17.1" font-size="4.6">
							{album.artist.length > 40 ? `${album.artist.slice(0, 39).trimEnd()}…` : album.artist}
						</text>
					{/if}
					<text class="print" x="9" y="44.8" fill={make.stripes[3]} font-size="2.6">STEREO</text>
					{#if tapeLength}
						<text
							class="print"
							x="91"
							y="45"
							text-anchor="end"
							fill={make.stripes[3]}
							font-size="4"
						>
							{tapeLength}
						</text>
					{/if}
					<!-- The scale for judging how much tape is left -->
					{#each Array.from({ length: 11 }, (_, i) => i) as i (i)}
						<path
							d="M {35 + i * 3} 40.8 v {i % 5 === 0 ? 2.4 : 1.4}"
							stroke={make.stripes[3]}
							stroke-width="0.35"
						/>
					{/each}
				</g>

				<!-- The window, and the reels behind it -->
				<g clip-path="url(#window-{album.id})">
					<rect {...WINDOW} fill="#a58c66" />
					{@render reel(LEFT, leftRadius, leftAngle, (gap) => (gap > wound ? 1 - gap : null))}
					{@render reel(RIGHT, rightRadius, rightAngle, (gap) => (gap < wound ? gap : null))}
					<rect {...WINDOW} fill="url(#glint-{album.id})" />
				</g>
				<rect {...WINDOW} rx="2" fill="none" stroke="#2a1a0e" stroke-width="0.9" />

				<!-- Stopped: what a tap would do -->
				<g class="mark" class:shown={!running && !winding}>
					<circle
						cx={W / 2}
						cy={REEL_Y}
						r="6.4"
						fill="#f1e3bf"
						stroke="#2a1a0e"
						stroke-width="0.6"
					/>
					<path
						d="M 48 {REEL_Y - 3.2} L 53.4 {REEL_Y} L 48 {REEL_Y + 3.2} Z"
						fill={make.stripes[2]}
						stroke={make.stripes[2]}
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
	<circle {cx} cy={REEL_Y} {r} fill="#3b2116" />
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
		<circle {cx} cy={REEL_Y} r={R_EMPTY} fill="#eadbb8" />
		<circle {cx} cy={REEL_Y} r="5" fill="#1d130c" />
		{#each [0, 60, 120, 180, 240, 300] as turn (turn)}
			<rect
				x={cx - 0.7}
				y={REEL_Y - 5.2}
				width="1.4"
				height="2.2"
				fill="#eadbb8"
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
		/* The shell's own corners. A box shadow, because a filter would be worked out
		   again on every frame the reels turn. */
		border-radius: 3% / 4.6875%;
		box-shadow: 0 1px 4px rgb(60 35 10 / 0.45);
		transition: transform 120ms ease-out;
	}
	.tape {
		cursor: pointer;
	}
	/* Gives under the finger, so a tap is felt before the music comes up. */
	svg:active {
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
	.print {
		font-family: Futura, 'Avenir Next', 'Century Gothic', var(--font-sans);
		font-weight: 700;
	}
</style>
