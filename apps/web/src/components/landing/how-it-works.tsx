import { ProductVideo } from "./product-video";

const steps = [
	{
		video: "step-task",
		title: "Describe the task",
		body: "Write what you want in plain language, or start from a GitHub issue. Pick the repository, branch and model, then send it.",
		label: "Real recording · writing a task",
		description:
			"A screen recording of the new chat page. A task is typed in plain language and sent, and the chat page opens with the run starting.",
	},
	{
		video: "step-parallel",
		title: "Run many at once",
		body: "Each chat gets its own isolated sandbox, so you can start several and go do something else. Watch any of them live, or wait for the notification.",
		label: "Real recording · two runs in parallel · sped up",
		description:
			"A screen recording of the chats list with two runs going at the same time, then one run's live activity as the agent reads and edits files.",
	},
	{
		video: "step-proof",
		title: "See the proof",
		body: "For web apps, the agent starts your app, checks the change in a real browser, and records it. You watch the video and see the screenshots before you read a line of code.",
		label: "Real recording · the agent's own proof video",
		description:
			"A screen recording of a finished chat. It scrolls up to the proof section, where the agent's own browser recording plays: the new button switches the app from light to dark and back. Below it are the screenshots the agent took of each state.",
	},
	{
		video: "step-merge",
		title: "Review and merge",
		body: "Every chat ends in a pull request with a summary of what changed and why, and the proof video linked in its description. Read the diff, then merge it from the app.",
		label: "Real recording · reviewing and merging",
		description:
			"A screen recording of a finished chat: the diff of the changed files, the pull request on GitHub with the proof linked in its description, the pull request being merged from the app, and GitHub showing it merged.",
	},
];

export function HowItWorks() {
	return (
		<section id="how" className="border-y-2 border-ink bg-surface">
			<div className="mx-auto flex max-w-310 flex-col gap-14 px-6 py-16 md:px-10 md:py-20">
				<div className="flex flex-col gap-4">
					<h2 className="max-w-[20ch] text-[clamp(30px,4vw,40px)] font-semibold leading-[1.1] tracking-[-0.035em]">
						From a sentence to a merged pull request.
					</h2>
					<p className="max-w-[52ch] text-lg leading-relaxed text-muted">
						These are recordings of the real app working on a real repository.
						Nothing is staged.
					</p>
				</div>

				<ol className="flex flex-col gap-16">
					{steps.map((step, index) => (
						<li
							key={step.video}
							className={`grid items-center gap-8 lg:gap-12 ${
								index % 2 === 1
									? "lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)]"
									: "lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]"
							}`}
						>
							<div
								className={`flex flex-col gap-4 ${index % 2 === 1 ? "lg:order-2" : ""}`}
							>
								<span className="pixel-flat grid size-8 place-items-center bg-accent font-mono text-sm font-semibold text-accent-foreground">
									{index + 1}
								</span>
								<h3 className="text-2xl font-semibold tracking-tight">
									{step.title}
								</h3>
								<p className="max-w-[42ch] text-lg leading-relaxed text-muted">
									{step.body}
								</p>
							</div>
							<ProductVideo
								name={step.video}
								label={step.label}
								description={step.description}
								width={1280}
								height={800}
							/>
						</li>
					))}
				</ol>
			</div>
		</section>
	);
}
