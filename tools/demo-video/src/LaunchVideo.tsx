import { loadFont as loadGeist } from "@remotion/google-fonts/Geist";
import { loadFont as loadGeistMono } from "@remotion/google-fonts/GeistMono";
import { loadFont as loadGeistPixel } from "@remotion/google-fonts/GeistPixel";
import type { CSSProperties, ReactNode } from "react";
import {
	AbsoluteFill,
	Easing,
	interpolate,
	OffthreadVideo,
	Sequence,
	staticFile,
	useCurrentFrame,
	useVideoConfig,
} from "remotion";

const { fontFamily: sans } = loadGeist("normal", {
	weights: ["400", "500", "600", "700"],
	subsets: ["latin"],
});
const { fontFamily: mono } = loadGeistMono("normal", {
	weights: ["400", "600"],
	subsets: ["latin"],
});
const { fontFamily: pixel } = loadGeistPixel();

// The landing page's light theme (apps/web/src/app/globals.css).
const C = {
	background: "oklch(1 0 0)",
	surface: "oklch(0.985 0 0)",
	ink: "oklch(0.14 0 0)",
	muted: "oklch(0.45 0 0)",
	accent: "oklch(0.89 0.15 95)",
	green: "oklch(0.68 0.16 150)",
	blue: "oklch(0.5 0.15 255)",
};

export const FPS = 30;

// MONTHLY_FREE_CREDITS in packages/db. Change both together.
const FREE_CREDITS = 200;

// Scene start frames. Each scene ends where the next begins.
const S = {
	intro: 0,
	headline: 100,
	task: 230,
	parallel: 410,
	proof: 590,
	merge: 800,
	features: 1010,
	free: 1190,
	soon: 1340,
	cta: 1520,
	end: 1730,
};
export const LAUNCH_DURATION = S.end;

const out = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const snappy = Easing.bezier(0.16, 1, 0.3, 1);
const overshoot = Easing.bezier(0.34, 1.56, 0.64, 1);

/** 0 to 1 over [start, start + length] frames, eased. */
function useIn(start: number, length = 14, easing = snappy) {
	const frame = useCurrentFrame();
	return interpolate(frame, [start, start + length], [0, 1], { ...out, easing });
}

/** A faint checkerboard, like the dithered surfaces on the site. */
function Dither({ opacity = 0.06 }: { opacity?: number }) {
	return (
		<AbsoluteFill
			style={{
				backgroundImage: `repeating-conic-gradient(${C.ink} 0% 25%, transparent 0% 50%)`,
				backgroundSize: "8px 8px",
				opacity,
			}}
		/>
	);
}

/** The pixel logo: a 4x4 checkerboard square. */
function Logo({ size, frameStart = 0 }: { size: number; frameStart?: number }) {
	const frame = useCurrentFrame();
	const cell = size / 4;
	const cells = [];
	for (let row = 0; row < 4; row++) {
		for (let col = 0; col < 4; col++) {
			const dark = (row + col) % 2 === 0;
			const delay = frameStart + (row + col) * 2;
			const s = interpolate(frame, [delay, delay + 8], [0, 1], { ...out, easing: overshoot });
			cells.push(
				<div
					key={`${row}-${col}`}
					style={{
						position: "absolute",
						left: col * cell,
						top: row * cell,
						width: cell,
						height: cell,
						background: dark ? C.ink : C.background,
						scale: s,
					}}
				/>,
			);
		}
	}
	return (
		<div
			style={{
				position: "relative",
				width: size,
				height: size,
				outline: `${Math.max(3, size / 24)}px solid ${C.ink}`,
			}}
		>
			{cells}
		</div>
	);
}

/** Words that drop in one after another. */
function Words({ text, start, stagger = 4, style }: { text: string; start: number; stagger?: number; style?: CSSProperties }) {
	const frame = useCurrentFrame();
	return (
		<span style={style}>
			{text.split(" ").map((word, i) => {
				const t = interpolate(frame, [start + i * stagger, start + i * stagger + 12], [0, 1], { ...out, easing: snappy });
				return (
					<span
						key={`${word}-${i}`}
						style={{ display: "inline-block", marginRight: "0.26em", opacity: t, translate: `0 ${(1 - t) * 40}px` }}
					>
						{word}
					</span>
				);
			})}
		</span>
	);
}

/** Text with the site's yellow highlight wiping in behind it. */
function Highlight({ children, start }: { children: ReactNode; start: number }) {
	const w = useIn(start, 14);
	return (
		<span style={{ position: "relative", display: "inline-block", padding: "0 0.12em" }}>
			<span
				style={{
					position: "absolute",
					inset: "0.08em 0 0.02em 0",
					background: C.accent,
					transformOrigin: "left center",
					scale: `${w} 1`,
				}}
			/>
			<span style={{ position: "relative" }}>{children}</span>
		</span>
	);
}

/** A chunky pixel frame around real app footage. */
function AppWindow({
	children,
	width,
	enter,
}: {
	children: ReactNode;
	width: number;
	enter: number;
}) {
	const t = useIn(enter, 18);
	const height = (width * 800) / 1280;
	return (
		<div
			style={{
				width,
				border: `5px solid ${C.ink}`,
				boxShadow: `16px 16px 0 ${C.ink}`,
				background: C.background,
				opacity: t,
				translate: `0 ${(1 - t) * 80}px`,
				scale: 0.96 + t * 0.04,
			}}
		>
			<div
				style={{
					height: 44,
					borderBottom: `4px solid ${C.ink}`,
					display: "flex",
					alignItems: "center",
					gap: 10,
					padding: "0 16px",
					background: C.surface,
				}}
			>
				{[C.ink, C.ink, C.ink].map((color, i) => (
					<div key={i} style={{ width: 14, height: 14, background: i === 0 ? C.accent : color, outline: `3px solid ${C.ink}` }} />
				))}
				<div style={{ fontFamily: mono, fontSize: 20, color: C.muted, marginLeft: 16 }}>code.prefill.here</div>
			</div>
			<div style={{ position: "relative", width: "100%", height, overflow: "hidden" }}>{children}</div>
		</div>
	);
}

function Clip({
	src,
	trimBefore,
	playbackRate = 1,
	style,
}: {
	src: string;
	trimBefore: number;
	playbackRate?: number;
	style?: CSSProperties;
}) {
	const { fps } = useVideoConfig();
	return (
		<OffthreadVideo
			src={staticFile(`demo/${src}.mp4`)}
			trimBefore={Math.round(trimBefore * fps)}
			playbackRate={playbackRate}
			muted
			style={{ width: "100%", height: "100%", objectFit: "cover", ...style }}
		/>
	);
}

/** A numbered step: big words on the left, real footage on the right. */
function Step({
	number,
	kicker,
	title,
	body,
	children,
}: {
	number: number;
	kicker: string;
	title: string;
	body: string;
	children: ReactNode;
}) {
	const badge = useIn(0, 10, overshoot);
	const kick = useIn(4, 12);
	const bodyIn = useIn(26, 16);
	return (
		<AbsoluteFill style={{ background: C.background }}>
			<Dither />
			<AbsoluteFill
				style={{
					flexDirection: "row",
					alignItems: "center",
					padding: "0 110px",
					gap: 80,
				}}
			>
				<div style={{ width: 560, display: "flex", flexDirection: "column", gap: 28 }}>
					<div style={{ display: "flex", alignItems: "center", gap: 20 }}>
						<div
							style={{
								width: 64,
								height: 64,
								display: "grid",
								placeItems: "center",
								background: C.accent,
								outline: `4px solid ${C.ink}`,
								fontFamily: mono,
								fontWeight: 600,
								fontSize: 34,
								scale: badge,
							}}
						>
							{number}
						</div>
						<div style={{ fontFamily: mono, fontSize: 26, textTransform: "uppercase", letterSpacing: 2, color: C.muted, opacity: kick }}>
							{kicker}
						</div>
					</div>
					<div style={{ fontFamily: sans, fontWeight: 650, fontSize: 92, lineHeight: 1.02, letterSpacing: -3, color: C.ink }}>
						<Words text={title} start={8} />
					</div>
					<div
						style={{
							fontFamily: sans,
							fontSize: 36,
							lineHeight: 1.35,
							color: C.muted,
							opacity: bodyIn,
							translate: `0 ${(1 - bodyIn) * 20}px`,
						}}
					>
						{body}
					</div>
				</div>
				<div style={{ flex: 1, display: "flex", justifyContent: "center" }}>{children}</div>
			</AbsoluteFill>
		</AbsoluteFill>
	);
}

/** A grid of squares that covers the frame and clears it, between scenes. */
function PixelWipe() {
	const frame = useCurrentFrame();
	const cols = 16;
	const rows = 9;
	const size = 1920 / cols;
	const squares = [];
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const d = c * 0.7 + r * 0.35;
			// Every square is in by frame 18.3 and none leaves before 20, so the cut at 19 is hidden.
			const s = interpolate(frame, [d, d + 5, d + 20, d + 25], [0, 1.03, 1.03, 0], out);
			squares.push(
				<div
					key={`${r}-${c}`}
					style={{
						position: "absolute",
						left: c * size,
						top: r * size,
						width: size,
						height: size,
						background: (r + c) % 2 === 0 ? C.ink : C.accent,
						scale: s,
					}}
				/>,
			);
		}
	}
	return <AbsoluteFill style={{ pointerEvents: "none" }}>{squares}</AbsoluteFill>;
}

function Intro() {
	const word = useIn(18, 14);
	const by = useIn(30, 12);
	const tag = useIn(48, 14);
	const frame = useCurrentFrame();
	const exit = interpolate(frame, [86, 100], [1, 0], out);
	return (
		<AbsoluteFill style={{ background: C.background, alignItems: "center", justifyContent: "center", opacity: exit }}>
			<Dither opacity={0.08} />
			<div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 48 }}>
				<div style={{ display: "flex", alignItems: "center", gap: 40 }}>
					<Logo size={150} frameStart={2} />
					<div style={{ display: "flex", alignItems: "baseline", gap: 24 }}>
						<span
							style={{
								fontFamily: sans,
								fontWeight: 700,
								fontSize: 170,
								letterSpacing: -6,
								color: C.ink,
								opacity: word,
								translate: `${(1 - word) * -30}px 0`,
							}}
						>
							code
						</span>
						<span style={{ fontFamily: mono, fontSize: 56, color: C.muted, opacity: by }}>by prefill</span>
					</div>
				</div>
				<div
					style={{
						fontFamily: pixel,
						fontSize: 40,
						letterSpacing: 4,
						textTransform: "uppercase",
						background: C.ink,
						color: C.accent,
						padding: "14px 28px",
						opacity: tag,
						scale: 0.9 + tag * 0.1,
					}}
				>
					an open-source cloud coding agent
				</div>
			</div>
		</AbsoluteFill>
	);
}

function Headline() {
	return (
		<AbsoluteFill style={{ background: C.background, alignItems: "center", justifyContent: "center" }}>
			<Dither />
			<div
				style={{
					fontFamily: sans,
					fontWeight: 700,
					fontSize: 168,
					lineHeight: 1.02,
					letterSpacing: -7,
					color: C.ink,
					textAlign: "center",
					width: 1500,
				}}
			>
				<Words text="Give it a task." start={6} stagger={5} />
				<br />
				<Words text="Get a" start={34} stagger={5} />
				<Highlight start={50}>
					<Words text="pull request." start={44} stagger={5} />
				</Highlight>
			</div>
		</AbsoluteFill>
	);
}

function TaskScene() {
	return (
		<Step number={1} kicker="Describe it" title="Say what you want." body="Plain words, or a GitHub issue. Pick the repo, branch and model.">
			<AppWindow width={1080} enter={6}>
				<Clip src="step-task" trimBefore={0} playbackRate={1.1} />
			</AppWindow>
		</Step>
	);
}

function ParallelScene() {
	const frame = useCurrentFrame();
	const words = ["reads", "edits", "runs", "checks"];
	const index = Math.floor(interpolate(frame, [40, 170], [0, words.length - 0.001], out));
	const pop = interpolate(frame % 32, [0, 8], [0.85, 1], { ...out, easing: overshoot });
	return (
		<Step number={2} kicker="Let it work" title="Run many at once." body="Every chat gets its own isolated sandbox. Start several and walk away.">
			<div style={{ position: "relative" }}>
				<AppWindow width={1080} enter={6}>
					<Clip src="step-parallel" trimBefore={7} playbackRate={2} />
				</AppWindow>
				<div
					style={{
						position: "absolute",
						right: -24,
						bottom: -40,
						display: "flex",
						alignItems: "center",
						gap: 14,
						fontFamily: mono,
						fontSize: 34,
						fontWeight: 600,
						background: C.ink,
						color: C.background,
						padding: "16px 26px",
						opacity: interpolate(frame, [30, 42], [0, 1], out),
						scale: frame > 40 ? pop : 1,
					}}
				>
					<span style={{ width: 16, height: 16, background: C.green, display: "inline-block" }} />
					agent {words[index]}
				</div>
			</div>
		</Step>
	);
}

function ProofScene() {
	const frame = useCurrentFrame();
	// The proof sits in the chat column on the left of the app, so zoom there.
	const zoom = interpolate(frame, [20, 44], [1, 1.55], { ...out, easing: snappy });
	const stamp = interpolate(frame, [70, 80], [0, 1], { ...out, easing: overshoot });
	return (
		<Step number={3} kicker="See the proof" title="It proves it works." body="It runs your app in a real browser, records it, and takes screenshots.">
			<div style={{ position: "relative" }}>
				<AppWindow width={1080} enter={6}>
					<Clip src="step-proof" trimBefore={3} playbackRate={1.3} style={{ scale: zoom, transformOrigin: "30% 34%" }} />
				</AppWindow>
				<div
					style={{
						position: "absolute",
						right: -30,
						top: 70,
						rotate: "4deg",
						fontFamily: pixel,
						fontSize: 40,
						textTransform: "uppercase",
						background: C.green,
						color: C.ink,
						outline: `4px solid ${C.ink}`,
						boxShadow: `8px 8px 0 ${C.ink}`,
						padding: "12px 22px",
						scale: stamp,
					}}
				>
					checks passed
				</div>
			</div>
		</Step>
	);
}

function MergeScene() {
	const frame = useCurrentFrame();
	const stamp = interpolate(frame, [176, 186], [0, 1], { ...out, easing: overshoot });
	return (
		<Step number={4} kicker="Review and merge" title="Merge it." body="Read the summary and the diff. Merge from the app when you are happy.">
			<div style={{ position: "relative" }}>
				<AppWindow width={1080} enter={6}>
					<Clip src="step-merge" trimBefore={15.5} playbackRate={1.6} />
				</AppWindow>
				<div
					style={{
						position: "absolute",
						left: "50%",
						top: "50%",
						translate: "-50% -50%",
						rotate: "-6deg",
						fontFamily: pixel,
						fontSize: 120,
						textTransform: "uppercase",
						color: "oklch(0.5 0.2 300)",
						background: C.background,
						outline: `8px solid oklch(0.5 0.2 300)`,
						padding: "10px 44px",
						scale: stamp,
						opacity: stamp,
					}}
				>
					merged
				</div>
			</div>
		</Step>
	);
}

const features = [
	{ title: "Open source", body: "AGPL-3.0. Host it yourself." },
	{ title: "Many at once", body: "One sandbox per chat." },
	{ title: "Our models or yours", body: "Bring your own key." },
	{ title: "Pay by the minute", body: "See every run's cost." },
];

function Features() {
	const frame = useCurrentFrame();
	const title = useIn(0, 14);
	return (
		<AbsoluteFill style={{ background: C.ink, alignItems: "center", justifyContent: "center" }}>
			<AbsoluteFill
				style={{
					backgroundImage: `repeating-conic-gradient(${C.background} 0% 25%, transparent 0% 50%)`,
					backgroundSize: "8px 8px",
					opacity: 0.05,
				}}
			/>
			<div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 70 }}>
				<div
					style={{
						fontFamily: sans,
						fontWeight: 700,
						fontSize: 110,
						letterSpacing: -4,
						color: C.background,
						opacity: title,
						translate: `0 ${(1 - title) * 30}px`,
					}}
				>
					Built to be <span style={{ color: C.accent }}>trusted</span>.
				</div>
				<div style={{ display: "grid", gridTemplateColumns: "repeat(2, 720px)", gap: 36 }}>
					{features.map((f, i) => {
						const t = interpolate(frame, [18 + i * 12, 30 + i * 12], [0, 1], { ...out, easing: overshoot });
						return (
							<div
								key={f.title}
								style={{
									background: i === 0 ? C.accent : C.background,
									outline: `5px solid ${C.background}`,
									boxShadow: `12px 12px 0 ${C.accent}`,
									padding: "34px 40px",
									display: "flex",
									flexDirection: "column",
									gap: 10,
									scale: t,
									opacity: t,
								}}
							>
								<div style={{ fontFamily: sans, fontWeight: 700, fontSize: 56, letterSpacing: -2, color: C.ink }}>{f.title}</div>
								<div style={{ fontFamily: mono, fontSize: 32, color: C.ink, opacity: 0.75 }}>{f.body}</div>
							</div>
						);
					})}
				</div>
			</div>
		</AbsoluteFill>
	);
}

function Free() {
	const frame = useCurrentFrame();
	const title = useIn(0, 14);
	const meter = interpolate(frame, [14, 60], [0, 1], { ...out, easing: Easing.bezier(0.2, 0.8, 0.3, 1) });
	const line = useIn(62, 14);
	// Spent down during the month, then topped up again.
	const refill = interpolate(frame, [90, 102, 112, 126], [1, 0.35, 0.35, 1], { ...out, easing: snappy });
	const count = Math.round(FREE_CREDITS * meter * refill);
	const refillLabel = interpolate(frame, [100, 110], [0, 1], out);
	const blocks = 20;
	return (
		<AbsoluteFill style={{ background: C.accent, alignItems: "center", justifyContent: "center" }}>
			<Dither opacity={0.07} />
			<div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 46 }}>
				<div
					style={{
						fontFamily: sans,
						fontWeight: 700,
						fontSize: 150,
						letterSpacing: -6,
						color: C.ink,
						opacity: title,
						translate: `0 ${(1 - title) * 30}px`,
					}}
				>
					Start free.
				</div>
				<div style={{ display: "flex", alignItems: "center", gap: 40 }}>
					<div style={{ fontFamily: pixel, fontSize: 170, color: C.ink, width: 360, textAlign: "right" }}>{count}</div>
					<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
						<div style={{ fontFamily: mono, fontSize: 40, color: C.ink, textTransform: "uppercase", letterSpacing: 2 }}>
							credits / month
						</div>
						<div style={{ display: "flex", gap: 6, outline: `5px solid ${C.ink}`, padding: 8, background: C.background }}>
							{Array.from({ length: blocks }, (_, i) => (
								<div
									key={i}
									style={{
										width: 26,
										height: 40,
										background: i < Math.round(meter * refill * blocks) ? C.ink : "transparent",
									}}
								/>
							))}
						</div>
						<div style={{ fontFamily: mono, fontSize: 30, color: C.ink, opacity: refillLabel }}>
							↻ topped up again on the 1st
						</div>
					</div>
				</div>
				<div
					style={{
						fontFamily: sans,
						fontWeight: 500,
						fontSize: 52,
						color: C.ink,
						textAlign: "center",
						opacity: line,
						translate: `0 ${(1 - line) * 20}px`,
					}}
				>
					The same free credits every month while we are testing.
					<br />
					No card. Nothing to pay.
				</div>
			</div>
		</AbsoluteFill>
	);
}

// Planned, not built: the same list as components/landing/feedback.tsx on the site.
const comingSoon = ["Connectors", "Buying credits", "More models", "Your idea"];

function Soon() {
	const frame = useCurrentFrame();
	const badge = useIn(0, 10, overshoot);
	const title = useIn(4, 14);
	const label = useIn(22, 12);
	const ask = useIn(96, 16);
	return (
		<AbsoluteFill style={{ background: C.background, alignItems: "center", justifyContent: "center" }}>
			<Dither opacity={0.08} />
			<div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 44 }}>
				<div
					style={{
						fontFamily: mono,
						fontWeight: 600,
						fontSize: 30,
						textTransform: "uppercase",
						letterSpacing: 2,
						background: C.accent,
						outline: `4px solid ${C.ink}`,
						padding: "10px 22px",
						scale: badge,
					}}
				>
					Early access
				</div>
				<div
					style={{
						fontFamily: sans,
						fontWeight: 700,
						fontSize: 132,
						letterSpacing: -5,
						color: C.ink,
						opacity: title,
						translate: `0 ${(1 - title) * 30}px`,
					}}
				>
					Built with you.
				</div>
				<div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 22 }}>
					<div style={{ fontFamily: mono, fontSize: 30, color: C.muted, textTransform: "uppercase", letterSpacing: 2, opacity: label }}>
						Coming soon · planned, not ready yet
					</div>
					<div style={{ display: "flex", gap: 28 }}>
						{comingSoon.map((item, i) => {
							const t = interpolate(frame, [30 + i * 12, 42 + i * 12], [0, 1], { ...out, easing: overshoot });
							const last = i === comingSoon.length - 1;
							return (
								<div
									key={item}
									style={{
										display: "flex",
										alignItems: "center",
										gap: 16,
										fontFamily: sans,
										fontWeight: 650,
										fontSize: 44,
										letterSpacing: -1,
										color: C.ink,
										background: last ? C.accent : C.surface,
										outline: `5px solid ${C.ink}`,
										boxShadow: `10px 10px 0 ${C.ink}`,
										padding: "22px 30px",
										opacity: t,
										scale: t,
									}}
								>
									<div
										style={{
											width: 22,
											height: 22,
											outline: `3px solid ${C.ink}`,
											backgroundImage: `repeating-conic-gradient(${C.ink} 0% 25%, ${C.background} 0% 50%)`,
											backgroundSize: "11px 11px",
										}}
									/>
									{item}
								</div>
							);
						})}
					</div>
				</div>
				<div
					style={{
						fontFamily: sans,
						fontWeight: 500,
						fontSize: 50,
						color: C.ink,
						textAlign: "center",
						opacity: ask,
						translate: `0 ${(1 - ask) * 20}px`,
					}}
				>
					Your feedback decides what we build next.
				</div>
			</div>
		</AbsoluteFill>
	);
}

function Cta() {
	const frame = useCurrentFrame();
	const badge = useIn(4, 12);
	const button = interpolate(frame, [40, 52], [0, 1], { ...out, easing: overshoot });
	const press = interpolate(frame, [96, 100, 106], [0, 1, 0], out);
	const foot = useIn(60, 16);
	const blink = Math.floor(frame / 15) % 2 === 0 ? 1 : 0.25;
	return (
		<AbsoluteFill style={{ background: C.background, alignItems: "center", justifyContent: "center" }}>
			<Dither opacity={0.08} />
			<div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 54 }}>
				<div
					style={{
						display: "flex",
						alignItems: "center",
						gap: 16,
						fontFamily: mono,
						fontSize: 32,
						textTransform: "uppercase",
						letterSpacing: 2,
						outline: `4px solid ${C.ink}`,
						padding: "12px 24px",
						background: C.surface,
						opacity: badge,
					}}
				>
					<span style={{ width: 18, height: 18, background: C.green, opacity: blink, display: "inline-block" }} />
					Invites going out by email
				</div>
				<div style={{ fontFamily: sans, fontWeight: 700, fontSize: 150, letterSpacing: -6, color: C.ink, textAlign: "center", lineHeight: 1.02 }}>
					<Words text="Your next PR" start={10} stagger={5} />
					<br />
					<Words text="is one sentence away." start={24} stagger={5} />
				</div>
				<div
					style={{
						fontFamily: sans,
						fontWeight: 600,
						fontSize: 52,
						background: C.accent,
						color: C.ink,
						outline: `5px solid ${C.ink}`,
						boxShadow: `${12 - press * 10}px ${12 - press * 10}px 0 ${C.ink}`,
						translate: `${press * 10}px ${press * 10}px`,
						padding: "26px 60px",
						scale: button,
					}}
				>
					Join the waitlist
				</div>
				<div style={{ display: "flex", alignItems: "center", gap: 28, opacity: foot }}>
					<Logo size={56} frameStart={60} />
					<div style={{ fontFamily: mono, fontSize: 40, color: C.ink }}>code.prefill.here</div>
					<div style={{ fontFamily: mono, fontSize: 32, color: C.muted }}>· {FREE_CREDITS} free credits a month</div>
				</div>
			</div>
		</AbsoluteFill>
	);
}

const scenes = [
	{ from: S.intro, to: S.headline, Component: Intro },
	{ from: S.headline, to: S.task, Component: Headline },
	{ from: S.task, to: S.parallel, Component: TaskScene },
	{ from: S.parallel, to: S.proof, Component: ParallelScene },
	{ from: S.proof, to: S.merge, Component: ProofScene },
	{ from: S.merge, to: S.features, Component: MergeScene },
	{ from: S.features, to: S.free, Component: Features },
	{ from: S.free, to: S.soon, Component: Free },
	{ from: S.soon, to: S.cta, Component: Soon },
	{ from: S.cta, to: S.end, Component: Cta },
];

// Wipes start 19 frames before a cut, when the squares cover the whole frame.
const wipes = [S.task, S.proof, S.features, S.free, S.soon, S.cta];

export const LaunchVideo = () => {
	return (
		<AbsoluteFill style={{ background: C.background }}>
			{scenes.map(({ from, to, Component }) => (
				<Sequence key={from} from={from} durationInFrames={to - from}>
					<Component />
				</Sequence>
			))}
			{wipes.map((at) => (
				<Sequence key={`wipe-${at}`} from={at - 19} durationInFrames={40}>
					<PixelWipe />
				</Sequence>
			))}
		</AbsoluteFill>
	);
};
