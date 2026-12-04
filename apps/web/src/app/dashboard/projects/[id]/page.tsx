import { getProjectContext, getProjectForUser, listChats, listEnvVars, listProjectSkills, MAX_CONTEXT_CHARS } from "@prefill/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { removeEnvVar } from "@/actions/project-setup";
import { PageHeader } from "@/components/dashboard/page-header";
import { buttonClass } from "@/components/ui/styles";
import { db } from "@/server/db";
import { suggestSetup } from "@/server/detect-setup";
import { requireSession } from "@/server/session";
import { ContextSection } from "./context-section";
import { EnvVarForm } from "./env-var-form";
import { SetupForm } from "./setup-form";
import { SkillsSection } from "./skills-section";
import { ChatList } from "@/components/dashboard/chat-list";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "Project setup" };

export default async function ProjectPage({
	params,
}: PageProps<"/dashboard/projects/[id]">) {
	const session = await requireSession();
	const { id } = await params;

	if (!z.uuid().safeParse(id).success) notFound();
	const project = await getProjectForUser(db, session.user.id, id);
	if (!project) notFound();

	const [envVars, skills, notes] = await Promise.all([
		listEnvVars(db, project.id),
		listProjectSkills(db, project.id),
		getProjectContext(db, project.id),
	]);

	const chats = await listChats(db, session.user.id, {
		projectId: project.id,
		limit: 10,
	});

	// Only for a project with nothing set up, so saved choices are never replaced.
	const untouched =
		!project.installCommand && !project.testCommand && !project.startCommand && project.appPort === null;
	const suggestion =
		untouched && project.installationId !== null
			? await suggestSetup(project.installationId, project.fullName)
			: null;

	return (
		<div className="flex flex-col gap-8">
			<PageHeader
				crumb={{ href: "/dashboard/projects", label: "Projects" }}
				title={project.fullName}
				description={
					<>
						{project.isPrivate ? "Private" : "Public"} · {project.defaultBranch}
						{project.installationId === null ? " · disconnected" : ""}
					</>
				}
				actions={
					project.installationId !== null ? (
						<>
							<Link href={`/dashboard/projects/${project.id}/files`} className={buttonClass("secondary")}>
								Browse code
							</Link>
							<Link
								href={`/dashboard/chats/new?project=${project.id}`}
								className={buttonClass("secondary")}
							>
								New chat
							</Link>
						</>
					) : null
				}
			/>

			<section className="flex flex-col gap-3">
				<h2 className="font-semibold">Chats</h2>
				{chats.length > 0 ? (
					<ChatList chats={chats} showProject={false} />
				) : (
					<p className="text-sm text-subtle">No chats yet.</p>
				)}
			</section>

			<section className="flex flex-col gap-3">
				<h2 className="font-semibold">Setup commands</h2>
				<p className="max-w-xl text-sm text-muted">
					These run in a fresh sandbox. Leave a field empty if the project does not
					need it.
				</p>
				<SetupForm
					projectId={project.id}
					{...(suggestion ?? {
						installCommand: project.installCommand ?? "",
						testCommand: project.testCommand ?? "",
						startCommand: project.startCommand ?? "",
						appPort: project.appPort?.toString() ?? "",
					})}
					webAccess={project.webAccess}
					suggested={suggestion !== null}
				/>
			</section>

			<section className="flex flex-col gap-3">
				<h2 className="font-semibold">Project notes</h2>
				<p className="max-w-xl text-sm text-muted">
					Shared notes every chat on this project starts from: what the project is, how it is built,
					where the work stands and what is planned. Agents read them at the start of each run and
					keep them up to date as they work, and you can edit them here. They are shown to the
					model as information, so keep secrets out.
				</p>
				<ContextSection
					projectId={project.id}
					content={notes.content}
					version={notes.version}
					updatedBy={notes.updatedBy}
					updatedAt={notes.updatedAt ? notes.updatedAt.toISOString().slice(0, 16).replace("T", " ") + " UTC" : null}
					maxChars={MAX_CONTEXT_CHARS}
				/>
			</section>

			<section className="flex flex-col gap-3">
				<h2 className="font-semibold">Skills</h2>
				<p className="max-w-xl text-sm text-muted">
					The agent looks for skills on{" "}
					<a href="https://skills.sh" target="_blank" rel="noreferrer" className="underline">
						skills.sh
					</a>{" "}
					by itself when a task would benefit from one, and adds it to this project without
					asking. Every run can use them next to the repository&apos;s own skills, and you can
					call one with /name. A copy is saved, so it only changes when it is updated. Skills
					are written by strangers, so review the list and remove anything you do not want the
					agent to follow.
				</p>
				<SkillsSection projectId={project.id} skills={skills} />
			</section>

			<section className="flex flex-col gap-3">
				<h2 className="font-semibold">Environment variables</h2>
				<p className="max-w-xl text-sm text-muted">
					Values are encrypted and never shown again. They are only handed to
					the sandbox while a run is working on this project. Saving an existing
					name replaces its value.
				</p>

				{envVars.length > 0 ? (
					<ul className="flex max-w-xl flex-col gap-2">
						{envVars.map((variable) => (
							<li
								key={variable.name}
								className="pixel-inset flex items-center justify-between gap-3 bg-surface p-3"
							>
								<span className="font-mono text-sm">
									{variable.name}
									<span className="text-subtle"> = ••••••••</span>
								</span>
								<form action={removeEnvVar}>
									<input type="hidden" name="projectId" value={project.id} />
									<input type="hidden" name="name" value={variable.name} />
									<SubmitButton className="text-sm underline" pending="Removing...">
										Remove
									</SubmitButton>
								</form>
							</li>
						))}
					</ul>
				) : (
					<p className="text-sm text-subtle">No variables yet.</p>
				)}

				<EnvVarForm projectId={project.id} />
			</section>
		</div>
	);
}
