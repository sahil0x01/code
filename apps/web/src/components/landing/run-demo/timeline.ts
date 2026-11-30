export type StepStatus = "waiting" | "running" | "done";
export type Screen = "connect" | "projects" | "task" | "run";
export type Tab = "log" | "changes";
export type Scene = ReturnType<typeof sceneAt>;

export const TASK = "Users stay logged in after their session expires";

export const CYCLE_MS = 16500;
export const FINAL_FRAME_MS = 13500;

const STARTING_BALANCE = 200;
const TOTAL_CREDITS = 12;

const PROJECTS_AT = 800;
const TASK_AT = 2200;
const TYPE_START = 2600;
const TYPE_MS_PER_CHAR = 40;
const RUN_START = 5200;
const RUN_END = 12000;

const stepDefs = [
	{ label: "Read the repository", start: 5200, end: 6400 },
	{ label: "Fix the session expiry check", start: 6400, end: 8400 },
	{ label: "Run the tests", start: 8400, end: 10800 },
	{ label: "Open a pull request", start: 10800, end: 12000 },
];

const logLines = [
	{ at: 5300, text: "> reading src/auth/session.ts" },
	{ at: 5800, text: "> reading src/auth/middleware.ts" },
	{ at: 6300, text: "> found: expiry is never checked" },
	{ at: 7000, text: "> editing src/auth/session.ts" },
	{ at: 7700, text: "> +2 -1" },
	{ at: 8500, text: "$ pnpm test" },
	{ at: 10600, text: "  42 passed" },
	{ at: 10900, text: "> pushing branch fix-session-expiry" },
	{ at: 11700, text: "> opening pull request" },
];

function clamp(value: number, min: number, max: number) {
	return Math.min(Math.max(value, min), max);
}

function screenAt(t: number): Screen {
	if (t < PROJECTS_AT) return "connect";
	if (t < TASK_AT) return "projects";
	if (t < RUN_START) return "task";
	return "run";
}

function tabAt(t: number): Tab {
	return t >= 7400 && t < 8400 ? "changes" : "log";
}

const urls: Record<Screen, string> = {
	connect: "/projects",
	projects: "/projects",
	task: "/tasks/new",
	run: "/runs/128",
};

const navs: Record<Screen, string> = {
	connect: "Projects",
	projects: "Projects",
	task: "Tasks",
	run: "Runs",
};

export function sceneAt(t: number) {
	const screen = screenAt(t);
	const tab = tabAt(t);
	const typedLength = clamp(
		Math.floor((t - TYPE_START) / TYPE_MS_PER_CHAR),
		0,
		TASK.length,
	);
	const spent = Math.round(
		TOTAL_CREDITS * clamp((t - RUN_START) / (RUN_END - RUN_START), 0, 1),
	);

	return {
		screen,
		url: urls[screen],
		nav: navs[screen],
		pressed:
			(t >= 600 && t < 800) ||
			(t >= 2000 && t < 2200) ||
			(t >= 5000 && t < RUN_START),
		typed: TASK.slice(0, typedLength),
		typing: t >= TYPE_START && typedLength < TASK.length,
		finished: t >= RUN_END,
		steps: stepDefs.map((step) => ({
			label: step.label,
			status: (t < step.start
				? "waiting"
				: t < step.end
					? "running"
					: "done") as StepStatus,
		})),
		logs: logLines
			.filter((line) => t >= line.at)
			.slice(-9)
			.map((line) => line.text),
		spent,
		balance: STARTING_BALANCE - spent,
		tab,
		prShown: t >= 12100,
		noticeShown: t >= 12900,
	};
}
