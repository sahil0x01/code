import { PageSkeleton } from "@/components/dashboard/page-skeleton";

export default function Loading() {
	return <PageSkeleton header={{ title: "Credits", description: "What your runs cost." }} rows={2} />;
}
