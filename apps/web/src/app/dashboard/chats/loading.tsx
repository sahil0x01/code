import { PageSkeleton } from "@/components/dashboard/page-skeleton";

export default function Loading() {
	return <PageSkeleton header={{ title: "Chats", description: "Your conversations with the agent, across all projects." }} rows={5} />;
}
