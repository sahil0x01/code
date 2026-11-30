import { listInvites, listUsersWithCredits, listWaitlist } from "@nullfuse/db";
import { revokeInviteAction, inviteWaitlistAction } from "@/actions/admin";
import { PageHeader } from "@/components/dashboard/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { buttonClass } from "@/components/ui/styles";
import { formatCredits } from "@/lib/format";
import { requireAdmin } from "@/server/admin";
import { db } from "@/server/db";
import { SettingsSection } from "../settings/section";
import { GrantForm, InviteForm } from "./admin-forms";

export const metadata = { title: "Admin" };

const date = (value: Date) => value.toISOString().slice(0, 10);

export default async function AdminPage() {
	await requireAdmin();
	const [invites, waitlist, users] = await Promise.all([listInvites(db), listWaitlist(db), listUsersWithCredits(db)]);

	return (
		<div className="flex flex-col gap-4">
			<PageHeader title="Admin" description="Who may sign in, and their credits." />

			<SettingsSection
				title="Invite"
				description="A GitHub username lets in that account. An email lets in a GitHub account whose verified email it is."
			>
				<InviteForm />
			</SettingsSection>

			<SettingsSection title={`Waitlist (${waitlist.length})`} description="People who asked to join and have no invite yet.">
				{waitlist.length === 0 ? (
					<p className="text-sm text-muted">Nobody is waiting.</p>
				) : (
					<ul className="flex flex-col divide-y divide-border">
						{waitlist.map((entry) => (
							<li key={entry.email} className="flex items-center justify-between gap-3 py-2 text-sm">
								<span className="min-w-0 truncate">{entry.email}</span>
								<span className="flex shrink-0 items-center gap-3">
									<span className="font-mono text-xs text-subtle">{date(entry.createdAt)}</span>
									<form action={inviteWaitlistAction}>
										<input type="hidden" name="who" value={entry.email} />
										<SubmitButton className={buttonClass("secondary", "sm")} pending="Inviting...">
											Invite
										</SubmitButton>
									</form>
								</span>
							</li>
						))}
					</ul>
				)}
			</SettingsSection>

			<SettingsSection title={`Invites (${invites.filter((i) => !i.revokedAt).length})`}>
				<ul className="flex flex-col divide-y divide-border">
					{invites.map((entry) => (
						<li key={entry.id} className="flex items-center justify-between gap-3 py-2 text-sm">
							<span className={`min-w-0 truncate ${entry.revokedAt ? "text-subtle line-through" : ""}`}>
								{entry.githubLogin ? `@${entry.githubLogin}` : entry.email}
							</span>
							<span className="flex shrink-0 items-center gap-3">
								<span className="font-mono text-xs text-subtle">{date(entry.createdAt)}</span>
								{!entry.revokedAt && (
									<form action={revokeInviteAction}>
										<input type="hidden" name="id" value={entry.id} />
										<SubmitButton className={buttonClass("danger", "sm")} pending="Revoking...">
											Revoke
										</SubmitButton>
									</form>
								)}
							</span>
						</li>
					))}
				</ul>
			</SettingsSection>

			<SettingsSection title={`Users (${users.length})`} description="Balances in credits. Revoking an invite signs the person out.">
				<ul className="flex flex-col divide-y divide-border">
					{users.map((entry) => (
						<li key={entry.id} className="flex items-center justify-between gap-3 py-2 text-sm">
							<span className="flex min-w-0 flex-col">
								<span className="truncate">{entry.name}</span>
								<span className="truncate text-xs text-muted">{entry.email}</span>
							</span>
							<span className="shrink-0 font-mono">{formatCredits(entry.balance)}</span>
						</li>
					))}
				</ul>
				{users.length > 0 && (
					<GrantForm users={users.map((entry) => ({ id: entry.id, label: `${entry.name} (${entry.email})` }))} />
				)}
			</SettingsSection>
		</div>
	);
}
