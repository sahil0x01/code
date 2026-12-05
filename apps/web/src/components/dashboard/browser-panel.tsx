"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/ui/styles";

type BrowserState = {
	sessionId?: string;
	status: "none" | "starting" | "live" | "closed" | "failed";
	url?: string | null;
	controller?: "agent" | "user";
	frameUrl?: string | null;
	frameSeq?: number;
	error?: string | null;
	canFrame?: boolean;
};

const empty: BrowserState = { status: "none" };

export function BrowserPanel({
	chatId,
	canBrowse,
	runActive,
}: {
	chatId: string;
	canBrowse: boolean;
	runActive: boolean;
}) {
	const [browser, setBrowser] = useState<BrowserState>(empty);
	const [text, setText] = useState("");
	const [problem, setProblem] = useState<string | null>(null);
	const [sending, setSending] = useState(false);
	const image = useRef<HTMLDivElement>(null);
	const lastWheel = useRef(0);

	const check = useCallback(async () => {
		try {
			const response = await fetch(`/api/chats/${chatId}/browser`, { cache: "no-store" });
			if (!response.ok) return;
			const next = (await response.json()) as BrowserState;
			setBrowser((old) =>
				// Keep the loaded image when it has not changed; a fresh link every poll would reload it.
				next.sessionId === old.sessionId && next.frameSeq === old.frameSeq
					? { ...next, frameUrl: old.frameUrl ?? next.frameUrl }
					: next,
			);
		} catch {
			// The next poll tries again.
		}
	}, [chatId]);

	useEffect(() => {
		let stopped = false;
		let busy = false;
		const tick = async () => {
			if (busy || stopped) return;
			busy = true;
			await check();
			busy = false;
		};
		void tick();
		const timer = setInterval(tick, browser.status === "live" ? 800 : 1500);
		return () => {
			stopped = true;
			clearInterval(timer);
		};
	}, [check, browser.status]);

	const send = useCallback(
		async (body: Record<string, unknown>) => {
			setSending(true);
			setProblem(null);
			try {
				const response = await fetch(`/api/chats/${chatId}/browser/commands`, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(body),
				});
				const result = (await response.json().catch(() => ({}))) as { error?: string };
				if (!response.ok) setProblem(result.error ?? "The browser did not accept that.");
				else void check();
			} catch {
				setProblem("The browser command could not be sent.");
			} finally {
				setSending(false);
			}
		},
		[chatId, check],
	);

	const controlled = browser.controller === "user";
	const live = browser.status === "live";

	useEffect(() => {
		const element = image.current;
		if (!element || !controlled) return;
		const onWheel = (event: WheelEvent) => {
			event.preventDefault();
			const now = Date.now();
			if (now - lastWheel.current < 180) return;
			lastWheel.current = now;
			void send({ kind: "scroll", dy: Math.round(event.deltaY) });
		};
		element.addEventListener("wheel", onWheel, { passive: false });
		return () => element.removeEventListener("wheel", onWheel);
	}, [controlled, send]);

	const click = (event: React.MouseEvent<HTMLImageElement>) => {
		if (!controlled) {
			setProblem("Take control of the browser before clicking.");
			return;
		}
		const rect = event.currentTarget.getBoundingClientRect();
		void send({
			kind: "click",
			x: Math.round(((event.clientX - rect.left) / rect.width) * 1280),
			y: Math.round(((event.clientY - rect.top) / rect.height) * 720),
		});
	};

	const type = () => {
		if (text.trim() === "") return;
		void send({ kind: "type", text });
		setText("");
	};

	const askAgent = async () => {
		setSending(true);
		setProblem(null);
		try {
			const response = await fetch(`/api/chats/${chatId}/browser/open`, { method: "POST" });
			const result = (await response.json().catch(() => ({}))) as { error?: string };
			if (!response.ok) setProblem(result.error ?? "The agent could not be asked.");
			else void check();
		} catch {
			setProblem("The agent could not be asked.");
		} finally {
			setSending(false);
		}
	};

	if (!canBrowse) {
		return (
			<div className="px-4 pt-3">
				<p className="text-sm text-muted">
					The live browser needs a start command and app port. Set them on the project&apos;s Setup
					page, then start a run that changes code.
				</p>
			</div>
		);
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
				<span className="flex items-center gap-2 font-mono text-xs uppercase">
					<span
						aria-hidden="true"
						className={`size-2 shrink-0 ${
							browser.status === "live"
								? "blink bg-blue"
								: browser.status === "failed"
									? "bg-red"
									: browser.status === "starting"
										? "bg-accent"
										: "bg-subtle"
						}`}
					/>
					{browser.status === "live"
						? "Live"
						: browser.status === "starting"
							? "Starting"
							: browser.status === "failed"
								? "Failed"
								: browser.status === "closed"
									? "Run ended"
									: "Waiting"}
				</span>
				{browser.url && (
					<span className="min-w-0 flex-1 truncate font-mono text-xs text-muted">{browser.url}</span>
				)}
				{live && (
					<button
						type="button"
						onClick={() => void send({ kind: "control", controller: controlled ? "agent" : "user" })}
						className={buttonClass(controlled ? "primary" : "secondary", "sm")}
					>
						{controlled ? "Hand back to agent" : "Take control"}
					</button>
				)}
			</div>

			{browser.status === "none" && (
				<div className="flex flex-col gap-2">
					<p className="text-sm text-muted">
						{runActive
							? "The agent has not opened the browser yet. It opens when a visual check is needed, or you can ask it to open now."
							: "No browser has been opened in this chat yet."}
					</p>
					{runActive && (
						<button
							type="button"
							disabled={sending}
							onClick={() => void askAgent()}
							className={buttonClass("secondary", "sm")}
						>
							{sending ? "Asking…" : "Ask the agent to open it"}
						</button>
					)}
				</div>
			)}
			{browser.status === "starting" && (
				<p className="text-sm text-muted">Starting the app and the browser. This can take a minute.</p>
			)}
			{browser.status === "failed" && (
				<p role="alert" className="text-sm text-red">
					{browser.error || "The live browser could not start."}
				</p>
			)}

			{(browser.status === "live" || browser.status === "closed") && (
				<>
					<div className="pixel-inset flex min-h-0 flex-1 items-center justify-center bg-black">
						{browser.frameUrl ? (
							<div
								ref={image}
								className="flex h-full w-full items-center justify-center overflow-hidden"
							>
								{/* A short-lived private R2 link. The image optimizer cannot fetch it. */}
								{/* eslint-disable-next-line @next/next/no-img-element */}
								<img
									key={browser.frameSeq}
									src={browser.frameUrl}
									alt="Live browser"
									onClick={click}
									className={`max-h-full w-full object-contain ${controlled ? "cursor-crosshair" : "cursor-default"}`}
								/>
							</div>
						) : (
							<p className="p-6 text-center text-sm text-muted">
								{browser.canFrame === false
									? "Live frames need video storage settings on this server."
									: "Waiting for the first frame. Open the page in the browser to see it here."}
							</p>
						)}
					</div>

					{live && (
						<div className="flex flex-col gap-2">
							<div className="flex flex-wrap items-center gap-2">
								<input
									value={text}
									onChange={(event) => setText(event.target.value)}
									onKeyDown={(event) => {
										if (event.key === "Enter") {
											event.preventDefault();
											type();
										}
									}}
									disabled={!controlled || sending}
									placeholder={
										controlled ? "Click a field in the page, then type here" : "Take control to type"
									}
									className="field min-w-0 flex-1"
									maxLength={20_000}
									aria-label="Text to type into the page"
								/>
								<button
									type="button"
									disabled={!controlled || sending || text.trim() === ""}
									onClick={type}
									className={buttonClass("secondary", "sm")}
								>
									Type
								</button>
							</div>
							<div className="flex flex-wrap gap-1.5">
								{["Enter", "Tab", "Escape", "Backspace", "ArrowDown", "ArrowUp"].map((key) => (
									<button
										key={key}
										type="button"
										disabled={!controlled || sending}
										onClick={() => void send({ kind: "key", key })}
										className="pixel bg-surface-2 px-2 py-1 font-mono text-xs disabled:text-subtle"
									>
										{key}
									</button>
								))}
								<span className="ml-auto font-mono text-xs text-subtle">
									{controlled ? "You have control" : "The agent is driving"}
								</span>
							</div>
						</div>
					)}
				</>
			)}

			{problem && (
				<p role="alert" className="text-sm text-red">
					{problem}
				</p>
			)}
		</div>
	);
}
