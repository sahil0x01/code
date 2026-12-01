import Link from "next/link";
import { freeCredits } from "@/lib/pricing";
import { site } from "@/lib/site";
import { ProductVideo } from "./product-video";
import { WaitlistForm } from "./waitlist-form";

export function Hero() {
	return (
		<section className="mx-auto flex max-w-310 flex-col gap-12 px-6 pb-14 pt-16 md:px-10 md:pt-20">
			<div className="grid items-end gap-8 lg:grid-cols-[minmax(0,1fr)_28rem] lg:gap-12">
				<div className="flex flex-col gap-6">
					<p className="pixel-flat inline-flex w-fit items-center gap-2 bg-surface px-3 py-1 font-mono text-xs uppercase">
						<span aria-hidden="true" className="blink size-2 bg-green" />
						Invites going out by email
					</p>
					<h1 className="max-w-[14ch] text-[clamp(44px,6vw,80px)] font-semibold leading-[1.02] tracking-tighter">
						Give it a task. Get a <span className="highlight">pull request</span>.
					</h1>
				</div>

				<div className="flex w-full max-w-md flex-col gap-5 lg:max-w-none">
					<p className="text-lg leading-relaxed text-muted">
						{site.description}
					</p>
					<div id="join" className="flex scroll-mt-6 flex-col gap-3">
						<WaitlistForm />
						<p className="text-sm text-muted">
							Start free: {freeCredits} credits every month while we test. No card needed.
						</p>
					</div>
					<p className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
						<span>
							Already invited?{" "}
							<Link href="/sign-in" className="font-medium text-foreground underline">
								Sign in with GitHub
							</Link>
						</span>
						<a href={site.repoUrl} className="underline hover:text-foreground">
							View on GitHub
						</a>
					</p>
				</div>
			</div>

			<ProductVideo
				name="launch"
				label="Launch film · made with real footage of the app"
				description="A short launch film for Code by Prefill. Motion graphics introduce the idea: give it a task, get a pull request. Then four steps, each shown with real footage of the app: describe the task, run many at once, the agent's proof that the change works, and merging the pull request. Then the features (open source, one sandbox per chat, our models or your own key, pay by the minute), and a free start: 200 credits a month while we test, topped up on the 1st, with nothing to pay. Then a scene called Built with you: early access, with connectors, buying credits, more models and your idea coming soon (planned, not ready yet), and your feedback deciding what comes next. It ends with an invitation to join the waitlist."
				width={1920}
				height={1080}
			/>
		</section>
	);
}
