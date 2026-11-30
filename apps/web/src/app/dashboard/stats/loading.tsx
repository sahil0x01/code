import { StatsPageSkeleton } from "@/components/dashboard/page-skeleton";

export default function Loading() {
	return <StatsPageSkeleton header={{ title: "Stats", description: "Everything your runs have done, from your own data." }} />;
}
