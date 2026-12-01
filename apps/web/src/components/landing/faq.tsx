import { freeCredits } from "@/lib/pricing";

const faqs = [
	{
		question: "How do the free credits work?",
		answer:
			`While we test, every account gets ${freeCredits} free credits a month. On the 1st of each month (UTC) your balance is topped up to ${freeCredits} again, so unused credits do not add up. They work with both of our models and with web use. DeepSeek Flash is the default: a typical coding task on it costs about 3 to 7 credits. The same task on DeepSeek V4 Pro costs about 12 to 30. There is nothing to pay for now.`,
	},
	{
		question: "What happens to my code?",
		answer:
			"Each run happens in an isolated sandbox that is deleted when the run ends. If a run is interrupted, it resumes from the last commit saved to its branch. We do not keep a copy of your repository, your code stays in GitHub. Run logs, which can include parts of your code, are kept until you delete the chat or your account.",
	},
	{
		question: "Which models does it use?",
		answer:
			"Our own models are DeepSeek V4 Flash and Pro, which are open-weight, served by Venice. You can also add your own API key and use another provider's models.",
	},
	{
		question: "What does a run cost?",
		answer:
			"It depends on the task and the model. A small task costs a few credits on our fast model, and much more on the larger one. You see the cost so far while it runs.",
	},
	{
		question: "What can it access on GitHub?",
		answer:
			"Only the repositories you choose when you install the GitHub app. It can read and write code and pull requests in those repositories, and nothing else.",
	},
	{
		question: "Can it change my main branch?",
		answer:
			"It works on its own branch and opens a pull request. Nothing reaches your main branch until you merge it.",
	},
	{
		question: "Can I run it myself?",
		answer:
			"Yes. It is open source under the AGPL-3.0 license, and the repository has a guide to running it on your own server.",
	},
];

export function Faq() {
	return (
		<section id="faq">
			<div className="mx-auto flex max-w-310 flex-col gap-9 px-6 py-16 md:px-10 md:py-20">
				<h2 className="max-w-[20ch] text-[clamp(30px,4vw,40px)] font-semibold leading-[1.1] tracking-[-0.035em]">
					Questions
				</h2>

				<div className="flex max-w-3xl flex-col gap-5">
					{faqs.map((faq) => (
						<details
							key={faq.question}
							className="group pixel bg-surface p-5 [--drop:4px]"
						>
							<summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium [&::-webkit-details-marker]:hidden">
								{faq.question}
								<span
									aria-hidden="true"
									className="font-mono group-open:hidden"
								>
									+
								</span>
								<span
									aria-hidden="true"
									className="hidden font-mono group-open:inline"
								>
									-
								</span>
							</summary>
							<p className="mt-3 leading-relaxed text-muted">{faq.answer}</p>
						</details>
					))}
				</div>
			</div>
		</section>
	);
}
