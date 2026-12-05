import type { RunStatus } from "@prefill/db";

const label: Record<RunStatus, string> = {
	queued: "Queued",
	running: "Running",
	succeeded: "Done",
	failed: "Failed",
	cancelled: "Cancelled",
};

const dot: Record<RunStatus, string> = {
	queued: "bg-subtle",
	running: "bg-blue",
	succeeded: "bg-green",
	failed: "bg-red",
	cancelled: "bg-subtle",
};

// A chat that has no runs yet shows a hollow dot (status null).
export function RunStatusDot({
	status,
	waiting = false,
}: {
	status: RunStatus | null;
	waiting?: boolean;
}) {
	return (
		<span
			aria-hidden="true"
			className={`size-2 shrink-0 ${waiting ? "bg-accent" : status ? dot[status] : "bg-border"} ${
				status === "running" && !waiting ? "blink" : ""
			}`}
		/>
	);
}

/** A result the user has not opened yet. */
export function UnreadMark() {
	return (
		<span className="ml-auto shrink-0 font-mono text-xs text-foreground">
			<span aria-hidden="true">new</span>
			<span className="sr-only">Unread result</span>
		</span>
	);
}

export function RunStatusBadge({
	status,
	ahead = 0,
	waiting = false,
}: {
	status: RunStatus;
	ahead?: number;
	waiting?: boolean;
}) {
	return (
		<span
			className={`inline-flex shrink-0 items-center gap-2 text-sm ${
				status === "failed" ? "text-red" : waiting ? "text-foreground" : "text-muted"
			}`}
		>
			<RunStatusDot status={status} waiting={waiting} />
			{waiting
				? "Waiting for you"
				: status === "queued" && ahead > 0
					? `Queued (${ahead} ahead)`
					: label[status]}
		</span>
	);
}
