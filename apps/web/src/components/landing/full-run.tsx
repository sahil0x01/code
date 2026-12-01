import { ProductVideo } from "./product-video";

export function FullRun() {
	return (
		<section id="watch" className="scroll-mt-6 pt-16 md:pt-20">
			<div className="mx-auto flex max-w-310 flex-col gap-9 px-6 pb-16 md:px-10 md:pb-20">
				<div className="flex flex-col gap-4">
					<h2 className="max-w-[24ch] text-[clamp(30px,4vw,40px)] font-semibold leading-[1.1] tracking-[-0.035em]">
						Watch one real task, start to merge.
					</h2>
					<p className="max-w-[56ch] text-lg leading-relaxed text-muted">
						No cuts to the story: a task in plain words, the agent at work, its
						proof in the chat, the diff, the pull request on GitHub, and the
						merge.
					</p>
				</div>
				<ProductVideo
					name="flow"
					label="Real recording · one task, start to merge · sped up"
					description="A screen recording of the real app, start to finish. A task is written in plain language: add a button that switches between a light and a dark theme. The agent works in its own sandbox. When it is done, the chat scrolls up to its proof: a browser recording of the button switching themes, played in the chat, with screenshots of each state. Then the summary, the diff, the pull request on GitHub, and the merge from the app."
					width={1280}
					height={800}
				/>
			</div>
		</section>
	);
}
