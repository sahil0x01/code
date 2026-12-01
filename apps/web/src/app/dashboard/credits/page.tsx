import {
	availableCredits,
	creditBalance,
	githubIdOf,
	hasClaimedFreeCredits,
	listCreditEntries,
} from "@prefill/db";
import Link from "next/link";
import { PageHeader } from "@/components/dashboard/page-header";
import { formatCredits } from "@/lib/format";
import { freeCredits } from "@/lib/pricing";
import { site } from "@/lib/site";
import { db } from "@/server/db";
import { requireSession } from "@/server/session";
import { SettingsSection } from "../settings/section";

export const metadata = { title: "Credits" };

const KIND = { free: "Free credits", grant: "Credits added", run: "Run" } as const;

export default async function CreditsPage() {
	const { user } = await requireSession();
	const [balance, available, entries] = await Promise.all([
		creditBalance(db, user.id),
		availableCredits(db, user.id),
		listCreditEntries(db, user.id),
	]);
	const held = balance - available;
	const githubId = await githubIdOf(db, user.id);
	const welcomed = githubId !== null && (await hasClaimedFreeCredits(db, githubId));

	return (
		<div className="flex max-w-xl flex-col gap-4">
			<PageHeader title="Credits" description="What your runs cost. One credit is one cent." />

			<section className="pixel-inset flex flex-col gap-2 bg-surface p-5">
				<p className="font-mono text-xs uppercase text-subtle">Balance</p>
				<p className="text-3xl font-semibold">{formatCredits(balance)}</p>
				{held > 0 && (
					<p className="text-sm text-muted">{formatCredits(held)} of it is used by runs that are working now.</p>
				)}
				{available <= 0 && welcomed && (
					<p role="alert" className="text-sm text-red">
						You are out of credits, so new runs will not start. While we test, free credits are topped up to{" "}
						{freeCredits} on the 1st of each month (UTC). Paying is not open yet; ask us for more at {site.contactEmail}.
					</p>
				)}
				{available <= 0 && !welcomed && (
					<p role="alert" className="text-sm text-red">
						Your welcome credits have not been added. They need a GitHub account that is old enough, and each
						month has a limited number. Sign in again later, or write to {site.contactEmail}.
					</p>
				)}
			</section>

			<SettingsSection
				title="How runs are charged"
				description="Our models cost what Venice charges us plus 20%. Every run, also on your own model, pays $0.30 an hour for its machine, by the minute. When the agent uses the web, each search or page read costs 0.12 credits. Spend your credits however you like. Runs stop when none are left."
			>
				{entries.length === 0 ? (
					<p className="text-sm text-muted">Nothing yet.</p>
				) : (
					<ul className="flex flex-col divide-y divide-border">
						{entries.map((entry) => (
							<li key={entry.id} className="flex items-center justify-between gap-3 py-2 text-sm">
								<span className="flex min-w-0 flex-col">
									{entry.kind === "run" && entry.chatId ? (
										<Link href={`/dashboard/chats/${entry.chatId}`} className="truncate underline hover:text-foreground">
											{KIND.run}
										</Link>
									) : (
										<span className="truncate">{entry.note ?? KIND[entry.kind]}</span>
									)}
									<span className="font-mono text-xs text-subtle">{entry.createdAt.toISOString().slice(0, 16).replace("T", " ")}</span>
								</span>
								<span className={`shrink-0 font-mono ${entry.amount < 0 ? "" : "text-green"}`}>
									{entry.amount > 0 ? "+" : ""}
									{formatCredits(entry.amount)}
								</span>
							</li>
						))}
					</ul>
				)}
			</SettingsSection>
		</div>
	);
}
