import { parseCrontab, run, runMigrations } from "graphile-worker";
import { loadEnv } from "./env";
import { CRONTAB, runTasks, upkeepTasks } from "./tasks";

// Two pools in one process, so long runs can never hold up sweeps and merges.
async function main() {
	const env = loadEnv();
	const connectionString = env.DATABASE_URL;
	await runMigrations({ connectionString });

	const runs = await run({
		connectionString,
		concurrency: env.WORKER_CONCURRENCY,
		taskList: runTasks,
		parsedCronItems: [],
		noHandleSignals: true,
	});
	const upkeep = await run({
		connectionString,
		concurrency: 3,
		taskList: upkeepTasks,
		parsedCronItems: parseCrontab(CRONTAB),
		noHandleSignals: true,
	});
	console.log(`worker started: ${env.WORKER_CONCURRENCY} runs at once`);

	// A run cut short here is not lost: its heartbeat stops, the sweep puts it back in the
	// queue, and it resumes from its last saved commit.
	let stopping = false;
	const stop = async (signal: string) => {
		if (stopping) return;
		stopping = true;
		console.log(`${signal}: stopping`);
		await Promise.race([
			Promise.allSettled([runs.stop(), upkeep.stop()]),
			new Promise((resolve) => setTimeout(resolve, 5_000)),
		]);
		process.exit(0);
	};
	process.on("SIGTERM", () => void stop("SIGTERM"));
	process.on("SIGINT", () => void stop("SIGINT"));

	await Promise.race([runs.promise, upkeep.promise]);
	if (stopping) return;
	console.error("a worker pool stopped unexpectedly");
	process.exit(1);
}

main().catch((error) => {
	console.error("worker failed to start", error);
	process.exit(1);
});
