import { freeCredits } from "@/lib/pricing";

const costs = [
	{ label: "our models", price: "+20%", what: "DeepSeek V4", note: "On top of the model provider's price." },
	{ label: "machine time", price: "$0.30", what: "an hour", note: "Billed by the minute, on any model." },
	{ label: "web use", price: "0.12", what: "credits", note: "For each search or page the agent reads." },
];

export function Pricing() {
	return (
		<section id="pricing">
			<div className="mx-auto flex max-w-310 flex-col gap-9 px-6 py-16 md:px-10 md:py-20">
				<div className="flex flex-col gap-4">
					<h2 className="max-w-[20ch] text-[clamp(30px,4vw,40px)] font-semibold leading-[1.1] tracking-[-0.035em]">
						Start free. See what every run costs.
					</h2>
					<p className="max-w-[52ch] text-lg leading-relaxed text-muted">
						No subscription and no card. 1 credit is worth 1 cent.{" "}
						<strong className="highlight font-semibold text-foreground">Buying credits is not open yet.</strong>
					</p>
				</div>

				<ul className="grid gap-7 sm:grid-cols-2 lg:grid-cols-4">
					<li className="pixel flex flex-col gap-3 bg-accent p-6 text-accent-foreground [--drop:6px]">
						<p className="font-mono text-xs uppercase">free</p>
						<p className="text-4xl font-semibold tracking-tight">$0</p>
						<p className="font-medium">{freeCredits} credits a month</p>
						<p className="text-sm">While we test. Topped up on the 1st; unused credits do not add up.</p>
					</li>

					{costs.map((cost) => (
						<li key={cost.label} className="pixel flex flex-col gap-3 bg-surface p-6 [--drop:6px]">
							<p className="font-mono text-xs uppercase text-subtle">{cost.label}</p>
							<p className="text-4xl font-semibold tracking-tight">{cost.price}</p>
							<p className="font-medium">{cost.what}</p>
							<p className="text-sm text-muted">{cost.note}</p>
						</li>
					))}
				</ul>

				<ul className="flex flex-col gap-2 text-sm text-muted">
					<li>With your own model key, your provider bills the model and you pay us only for machine and web use.</li>
					<li>Spend your credits however you like. Runs stop when none are left, and keep the work they saved.</li>
					<li>
						With an invite, your free credits start when you first sign in. Once sign-up opens to everyone, new
						accounts will need a GitHub account at least 30 days old, and a limited number will get them each month.
					</li>
				</ul>

				<a
					href="#waitlist"
					className="pixel pressable inline-flex h-10.5 w-fit items-center bg-accent px-5 text-sm font-medium text-accent-foreground"
				>
					Join the waitlist
				</a>
			</div>
		</section>
	);
}
