import { PageSkeleton } from "@/components/dashboard/page-skeleton";

export default function Loading() {
	return <PageSkeleton header={{ crumb: { href: "/dashboard/projects", label: "Projects" }, title: "Add repositories", description: "Pick the repositories the agent can work on." }} rows={5} />;
}
