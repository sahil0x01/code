import { listInstallations } from "@nullfuse/db";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PageHeader } from "@/components/dashboard/page-header";
import { buttonClass } from "@/components/ui/styles";
import { installationDetails } from "@/lib/github-app";
import { canCreateRepos } from "@/lib/new-repo";
import { db } from "@/server/db";
import { requireSession } from "@/server/session";
import { CreateForm } from "./create-form";

export const metadata = { title: "New repository" };

export default async function CreateProjectPage({
	searchParams,
}: PageProps<"/dashboard/projects/create">) {
	const session = await requireSession();
	const { installation: requested } = await searchParams;

	const installations = (await listInstallations(db, session.user.id)).filter(
		(i) => !i.suspendedAt,
	);
	if (installations.length === 0) redirect("/dashboard/projects");

	const selected =
		installations.find((i) => String(i.id) === requested) ?? installations[0];

	// GitHub is asked at request time only: a prefetch's prerender would abort the call.
	await connection();
	let details: Awaited<ReturnType<typeof installationDetails>> | null = null;
	try {
		details = await installationDetails(selected.id);
	} catch (error) {
		console.error("reading installation failed", error);
	}

	return (
		<div className="flex flex-col gap-6">
			<PageHeader
				crumb={{ href: "/dashboard/projects", label: "Projects" }}
				title="New repository"
				description="Creates a repository on GitHub with a README and adds it as a project."
			/>

			{installations.length > 1 ? (
				<nav className="flex flex-wrap gap-2">
					{installations.map((i) => (
						<Link
							key={i.id}
							href={`/dashboard/projects/create?installation=${i.id}`}
							className={`pixel pressable px-3 py-1 text-sm ${
								i.id === selected.id
									? "bg-accent text-accent-foreground"
									: "bg-surface-2"
							}`}
						>
							{i.accountLogin}
						</Link>
					))}
				</nav>
			) : null}

			{details === null ? (
				<p className="max-w-xl text-muted">
					We could not reach {selected.accountLogin} on GitHub. The app may have been
					removed. Try again in a moment.
				</p>
			) : !canCreateRepos(details.permissions) ? (
				<div className="flex max-w-xl flex-col items-start gap-3">
					<p className="text-muted">
						The app is not allowed to create repositories on {selected.accountLogin}.
						Accept the &ldquo;Repository creation&rdquo; permission in the app&rsquo;s
						settings on GitHub, then reload this page.
					</p>
					<a href={details.settingsUrl} target="_blank" rel="noreferrer" className={buttonClass()}>
						Open GitHub settings
					</a>
				</div>
			) : (
				<CreateForm
					key={selected.id}
					installationId={selected.id}
					accountLogin={selected.accountLogin}
				/>
			)}
		</div>
	);
}
