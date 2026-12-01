import Link from "next/link";
import { freeCredits } from "@/lib/pricing";
import { WaitlistForm } from "./waitlist-form";

const steps = [
	{
		title: "Join with your email",
		body: "Use the email on your GitHub account.",
	},
	{
		title: "Get an invite by email",
		body: "We send invites in small batches, in the order people joined.",
	},
	{
		title: "Sign in with GitHub",
		body: `Start free with ${freeCredits} credits, topped up every month while we test. No card needed.`,
	},
];

export function Waitlist() {
	return (
		<section id="waitlist" className="scroll-mt-6 border-t-2 border-ink bg-surface">
			<div className="mx-auto grid max-w-310 items-start gap-10 px-6 py-16 md:px-10 md:py-20 lg:grid-cols-2">
				<div className="flex flex-col gap-6">
					<h2 className="max-w-[18ch] text-[clamp(30px,4vw,40px)] font-semibold leading-[1.1] tracking-[-0.035em]">
						Invites are going out by email.
					</h2>
					<p className="max-w-[48ch] text-lg leading-relaxed text-muted">
						Code is invite-only while we grow it carefully. Join the waitlist
						and your invite will arrive in your inbox.
					</p>
					<ol className="flex flex-col gap-4">
						{steps.map((step, index) => (
							<li key={step.title} className="flex gap-4">
								<span className="pixel-flat grid size-8 shrink-0 place-items-center bg-accent font-mono text-sm font-semibold text-accent-foreground">
									{index + 1}
								</span>
								<div className="flex flex-col gap-1">
									<p className="font-medium">{step.title}</p>
									<p className="text-sm text-muted">{step.body}</p>
								</div>
							</li>
						))}
					</ol>
				</div>

				<div className="pixel flex flex-col gap-5 bg-background p-6 [--drop:8px] md:p-8">
					<p className="text-xl font-semibold tracking-tight">
						Get on the list
					</p>
					<WaitlistForm />
					<p className="border-t border-border pt-4 text-sm text-muted">
						Already invited?{" "}
						<Link href="/sign-in" className="font-medium text-foreground underline">
							Sign in with GitHub
						</Link>
					</p>
				</div>
			</div>
		</section>
	);
}
