import { FormSkeleton } from "@/components/dashboard/page-skeleton";

export default function Loading() {
	return <FormSkeleton header={{ crumb: { href: "/dashboard/chats", label: "Chats" }, title: "New chat", description: "Describe the work. You can keep talking to the agent in the same chat afterwards." }} fields={2} />;
}
