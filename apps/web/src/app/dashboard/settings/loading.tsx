import { FormSkeleton } from "@/components/dashboard/page-skeleton";

export default function Loading() {
	return <FormSkeleton header={{ title: "Settings", description: "Your account, notifications, models and data." }} fields={4} />;
}
