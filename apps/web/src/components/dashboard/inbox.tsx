"use client";

import type { FinishedRun, PendingQuestion } from "@prefill/db";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useState } from "react";
import {
	type InboxResponse,
	inboxSignature,
	newlyAsked,
	newlyFinished,
	notificationText,
	questionText,
} from "@/lib/notify";

const VISIBLE_MS = 5_000;
// Browsers slow timers in hidden tabs further, so a notification can take about a minute.
const HIDDEN_MS = 15_000;
const MAX_TOASTS = 3;
// The chat stays marked unread, so a toast does not need to wait to be closed.
const TOAST_MS = 10_000;

const NeedsReview = createContext(0);
export const useNeedsReview = () => useContext(NeedsReview);

const chatPath = (chatId: string) => `/dashboard/chats/${chatId}`;

type Notice =
	| { kind: "run"; run: FinishedRun }
	| { kind: "question"; question: PendingQuestion };

function showBrowserNotification(notice: Notice, open: (path: string) => void) {
	if (!("Notification" in window) || Notification.permission !== "granted") return;
	try {
		const run = notice.kind === "run" ? notice.run : null;
		const question = notice.kind === "question" ? notice.question : null;
		const shown = new Notification(
			run ? notificationText(run) : questionText(question!),
			{
				body: run ? run.title : question!.title,
				tag: run ? run.runId : question!.id,
			},
		);
		shown.onclick = () => {
			window.focus();
			open(chatPath(run ? run.chatId : question!.chatId));
			shown.close();
		};
	} catch {
		// Some mobile browsers only allow notifications from a service worker.
	}
}

/** Watches for finished runs and waiting questions while any dashboard tab is open. */
export function InboxProvider({ children }: { children: React.ReactNode }) {
	const router = useRouter();
	const [needsReview, setNeedsReview] = useState(0);
	const [toasts, setToasts] = useState<Notice[]>([]);

	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		let stopped = false;
		let loading = false;
		// Null until the first answer: what was already waiting is not announced.
		let known: Set<string> | null = null;
		let knownQuestions: Set<string> | null = null;
		let signature = "";

		const check = async () => {
			if (loading || stopped) return;
			loading = true;
			clearTimeout(timer);
			try {
				const response = await fetch("/api/inbox", { cache: "no-store" });
				if (response.status === 401) stopped = true;
				if (!response.ok || stopped) return;
				const inbox: InboxResponse = await response.json();
				setNeedsReview(inbox.needsReview);

				const next = inboxSignature(inbox);
				if (signature && next !== signature) router.refresh();
				signature = next;

				const onThisChat = (chatId: string) =>
					document.visibilityState === "visible" && location.pathname === chatPath(chatId);
				if (known) {
					const fresh = newlyFinished(known, inbox).filter(
						// The user is already looking at this one.
						(run) => !onThisChat(run.chatId),
					);
					const asked =
						knownQuestions === null
							? []
							: newlyAsked(knownQuestions, inbox).filter(
									(question) => !onThisChat(question.chatId),
								);
					for (const run of fresh) showBrowserNotification({ kind: "run", run }, (path) => router.push(path));
					for (const question of asked) {
						showBrowserNotification({ kind: "question", question }, (path) => router.push(path));
					}
					const notices: Notice[] = [
						...asked.map((question) => ({ kind: "question" as const, question })),
						...fresh.map((run) => ({ kind: "run" as const, run })),
					];
					if (notices.length > 0) setToasts((old) => [...notices, ...old].slice(0, MAX_TOASTS));
				}
				known = new Set([...(known ?? []), ...inbox.finished.map((run) => run.runId)]);
				knownQuestions = new Set([
					...(knownQuestions ?? []),
					...inbox.questions.map((question) => question.id),
				]);
			} catch {
				// Offline or the server restarted: the next check tries again.
			} finally {
				loading = false;
				if (!stopped) {
					timer = setTimeout(check, document.visibilityState === "visible" ? VISIBLE_MS : HIDDEN_MS);
				}
			}
		};

		const onVisible = () => {
			if (document.visibilityState === "visible") check();
		};
		document.addEventListener("visibilitychange", onVisible);
		check();
		return () => {
			stopped = true;
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, [router]);

	const dismiss = useCallback(
		(key: string) =>
			setToasts((old) =>
				old.filter((notice) =>
					notice.kind === "run" ? notice.run.runId !== key : notice.question.id !== key,
				),
			),
		[],
	);

	return (
		<NeedsReview value={needsReview}>
			{children}
			<Suspense>
				<Toasts notices={toasts} dismiss={dismiss} />
			</Suspense>
		</NeedsReview>
	);
}

// Reads the current path, so it must sit under a <Suspense> boundary.
function Toasts({ notices, dismiss }: { notices: Notice[]; dismiss(key: string): void }) {
	const pathname = usePathname();

	return (
		<ul
			aria-live="polite"
			className="fixed right-4 bottom-4 z-50 flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-2"
		>
			{notices
				.filter((notice) => {
					const chatId = notice.kind === "run" ? notice.run.chatId : notice.question.chatId;
					return pathname !== chatPath(chatId);
				})
				.map((notice) =>
					notice.kind === "run" ? (
						<Toast key={notice.run.runId} run={notice.run} dismiss={dismiss} />
					) : (
						<QuestionToast key={notice.question.id} question={notice.question} dismiss={dismiss} />
					),
				)}
		</ul>
	);
}

function Toast({ run, dismiss }: { run: FinishedRun; dismiss(key: string): void }) {
	useEffect(() => {
		const timer = setTimeout(() => dismiss(run.runId), TOAST_MS);
		return () => clearTimeout(timer);
	}, [run.runId, dismiss]);

	return (
		<li className="slide-in pixel-inset flex items-start gap-2 bg-surface p-3">
			<Link
				href={chatPath(run.chatId)}
				onClick={() => dismiss(run.runId)}
				className="flex min-w-0 flex-1 flex-col gap-0.5"
			>
				<span className={`text-sm font-medium ${run.status === "failed" ? "text-red" : "text-green"}`}>
					{notificationText(run)}
				</span>
				<span className="truncate text-sm text-muted">{run.title}</span>
			</Link>
			<button
				type="button"
				onClick={() => dismiss(run.runId)}
				aria-label="Dismiss"
				className="px-1 text-muted hover:text-foreground"
			>
				×
			</button>
		</li>
	);
}

function QuestionToast({
	question,
	dismiss,
}: {
	question: PendingQuestion;
	dismiss(key: string): void;
}) {
	useEffect(() => {
		const timer = setTimeout(() => dismiss(question.id), TOAST_MS);
		return () => clearTimeout(timer);
	}, [question.id, dismiss]);

	return (
		<li className="slide-in pixel-inset flex items-start gap-2 border-l-4 border-accent bg-surface p-3">
			<Link
				href={chatPath(question.chatId)}
				onClick={() => dismiss(question.id)}
				className="flex min-w-0 flex-1 flex-col gap-0.5"
			>
				<span className="text-sm font-medium text-foreground">{questionText(question)}</span>
				<span className="truncate text-sm text-muted">{question.title}</span>
			</Link>
			<button
				type="button"
				onClick={() => dismiss(question.id)}
				aria-label="Dismiss"
				className="px-1 text-muted hover:text-foreground"
			>
				×
			</button>
		</li>
	);
}
