import { getProjectForUser } from "@nullfuse/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { FileBrowser } from "@/components/dashboard/file-browser";
import { db } from "@/server/db";
import { requireSession } from "@/server/session";

export const metadata = { title: "Files" };

export default async function ProjectFilesPage({
	params,
}: PageProps<"/dashboard/projects/[id]/files">) {
	const session = await requireSession();
	const { id } = await params;

	if (!z.uuid().safeParse(id).success) notFound();
	const project = await getProjectForUser(db, session.user.id, id);
	if (!project) notFound();

	return (
		// Covers the area beside the sidebar, so the tree and the file scroll by themselves.
		<div className="flex min-h-[70dvh] flex-col bg-background md:fixed md:inset-y-0 md:right-0 md:left-64 md:min-h-0">
			<header className="flex shrink-0 flex-col gap-1 border-b border-border pb-3 md:px-3 md:py-2.5">
				<Link
					href={`/dashboard/projects/${project.id}`}
					className="w-fit font-mono text-xs uppercase text-subtle hover:text-foreground"
				>
					← Project
				</Link>
				<h1 className="break-words text-lg font-semibold">{project.fullName}</h1>
			</header>
			<FileBrowser key={project.id} projectId={project.id} branch={null} />
		</div>
	);
}
