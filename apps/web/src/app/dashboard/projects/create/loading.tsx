import { FormSkeleton } from "@/components/dashboard/page-skeleton";

export default function Loading() {
	return <FormSkeleton header={{ crumb: { href: "/dashboard/projects", label: "Projects" }, title: "New repository", description: "Creates a repository on GitHub with a README and adds it as a project." }} />;
}
