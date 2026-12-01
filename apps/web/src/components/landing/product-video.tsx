"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

type Props = {
	/** File name in public/demo, without the extension. */
	name: string;
	/** What the recording shows, for people who cannot see it. */
	description: string;
	/** Shown above the video, for example "real recording, 6x speed". */
	label: string;
	width: number;
	height: number;
};

function subscribeToReducedMotion(onChange: () => void) {
	const query = window.matchMedia("(prefers-reduced-motion: reduce)");
	query.addEventListener("change", onChange);
	return () => query.removeEventListener("change", onChange);
}

const getReducedMotion = () =>
	window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const getServerReducedMotion = () => false;

/**
 * A muted screen recording of the real app. It plays only while it is on
 * screen, can be paused, and never starts by itself for people who prefer
 * reduced motion.
 */
export function ProductVideo({ name, description, label, width, height }: Props) {
	const ref = useRef<HTMLVideoElement>(null);
	const [paused, setPaused] = useState(false);
	const [playing, setPlaying] = useState(false);
	const reducedMotion = useSyncExternalStore(
		subscribeToReducedMotion,
		getReducedMotion,
		getServerReducedMotion,
	);

	useEffect(() => {
		const video = ref.current;
		if (!video || paused || reducedMotion) {
			video?.pause();
			return;
		}
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) {
					video.play().catch(() => setPlaying(false));
				} else {
					video.pause();
				}
			},
			{ threshold: 0.35 },
		);
		observer.observe(video);
		return () => observer.disconnect();
	}, [paused, reducedMotion]);

	function toggle() {
		const video = ref.current;
		if (!video) return;
		if (video.paused) {
			setPaused(false);
			video.play().catch(() => setPlaying(false));
		} else {
			setPaused(true);
			video.pause();
		}
	}

	return (
		<figure className="flex flex-col gap-2">
			<div className="flex items-center justify-between gap-4">
				<figcaption className="font-mono text-xs uppercase text-subtle">
					{label}
				</figcaption>
				<button
					type="button"
					onClick={toggle}
					className="pixel pressable inline-flex h-7 items-center bg-surface px-3 font-mono text-xs uppercase"
				>
					{playing ? "Pause" : "Play"}
				</button>
			</div>
			<div className="pixel overflow-hidden bg-surface [--drop:6px]">
				<video
					ref={ref}
					muted
					loop
					playsInline
					preload="metadata"
					poster={`/demo/${name}.jpg`}
					width={width}
					height={height}
					aria-label={description}
					onPlaying={() => setPlaying(true)}
					onPause={() => setPlaying(false)}
					className="block h-auto w-full"
				>
					<source src={`/demo/${name}.mp4`} type="video/mp4" />
				</video>
			</div>
		</figure>
	);
}
