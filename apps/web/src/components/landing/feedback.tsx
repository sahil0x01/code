import { site } from "@/lib/site";

// Planned, not built. Keep this list to things we mean to ship, and say so on the page.
const comingSoon = [
	{
		title: "Connectors",
		body: "Bring context from the tools your team already uses into a chat.",
	},
	{
		title: "Buying credits",
		body: "Credit packs for when the free monthly credits are not enough.",
	},
	{
		title: "More models",
		body: "More of our own models to choose from, next to bringing your own key.",
	},
	{
		title: "Your idea",
		body: "Tell us what would make Code part of how you work.",
	},
];

export function Feedback() {
	const issues = `${site.repoUrl}/issues/new`;
	return (
		<section id="feedback" className="scroll-mt-6">
			<div className="mx-auto grid max-w-310 items-start gap-10 px-6 py-16 md:px-10 md:py-20 lg:grid-cols-2">
				<div className="flex flex-col gap-5">
					<p className="pixel-flat w-fit bg-accent px-3 py-1 font-mono text-xs font-semibold uppercase text-accent-foreground">
						Early access
					</p>
					<h2 className="max-w-[20ch] text-[clamp(30px,4vw,40px)] font-semibold leading-[1.1] tracking-[-0.035em]">
						We are building this with you.
					</h2>
					<p className="max-w-[52ch] text-lg leading-relaxed text-muted">
						This is an early version, and your feedback decides what we build
						next. Tell us what worked, what broke, and what you wish it did.
					</p>
					<div className="flex flex-wrap items-center gap-3">
						<a
							href={`mailto:${site.contactEmail}?subject=${encodeURIComponent("Feedback on Code")}`}
							className="pixel pressable inline-flex h-10.5 items-center bg-accent px-5 text-sm font-medium text-accent-foreground"
						>
							Send feedback
						</a>
						<a
							href={`${issues}?template=feature_request.yml`}
							className="pixel pressable inline-flex h-10.5 items-center bg-surface px-5 text-sm font-medium"
						>
							Request a feature
						</a>
						<a
							href={`${issues}?template=bug_report.yml`}
							className="text-sm text-muted underline hover:text-foreground"
						>
							Report a bug
						</a>
					</div>
				</div>

				<div className="pixel flex flex-col gap-5 bg-surface p-6 [--drop:6px] md:p-8">
					<div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
						<h3 className="text-xl font-semibold tracking-tight">Coming soon</h3>
						<span className="font-mono text-xs uppercase text-subtle">planned, not ready yet</span>
					</div>
					<ul className="flex flex-col">
						{comingSoon.map((item) => (
							<li
								key={item.title}
								className="flex flex-col gap-1 border-b border-border py-4 first:pt-0 last:border-b-0 last:pb-0"
							>
								<p className="flex items-center gap-2 font-medium">
									<span aria-hidden="true" className="dither size-3 shrink-0 bg-background pixel-flat" />
									{item.title}
								</p>
								<p className="text-sm leading-relaxed text-muted">{item.body}</p>
							</li>
						))}
					</ul>
				</div>
			</div>
		</section>
	);
}
