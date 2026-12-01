import { freeCredits } from "@/lib/pricing";

const facts = [
	{
		title: "Invite-only for now",
		body: "Join the waitlist and your invite arrives by email.",
	},
	{
		title: "Sign in with GitHub",
		body: "GitHub is the only way to sign in. Use the email on your GitHub account for the waitlist.",
	},
	{
		title: "Buying credits is not open yet",
		body: `Everyone gets ${freeCredits} free credits a month while we test. There is nothing to pay.`,
	},
	{
		title: "GitHub repositories only",
		body: "You choose which repositories the GitHub app can reach.",
	},
	{
		title: "Early version, feedback wanted",
		body: "Things will change. Tell us what works and what does not; connectors and more are coming.",
	},
	{
		title: "One account per person",
		body: "Free credits go to each GitHub account once a month. Extra accounts get nothing more.",
	},
];

export function GoodToKnow() {
	return (
		<section aria-labelledby="good-to-know" className="border-y-2 border-ink bg-accent text-accent-foreground">
			<div className="mx-auto flex max-w-310 flex-col gap-7 px-6 py-10 md:px-10 md:py-12">
				<h2 id="good-to-know" className="font-mono text-sm font-semibold uppercase tracking-wide">
					Good to know before you join
				</h2>
				<ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
					{facts.map((fact) => (
						<li key={fact.title} className="pixel flex flex-col gap-1.5 bg-background p-5 text-foreground [--drop:4px]">
							<p className="font-semibold">{fact.title}</p>
							<p className="text-sm leading-relaxed text-muted">{fact.body}</p>
						</li>
					))}
				</ul>
			</div>
		</section>
	);
}
