import type { ChangeKind } from "@/lib/file-changes";

/** The letters and colours code editors use for Git changes. */
export const changeStyles: Record<ChangeKind, { letter: string; label: string; tone: string }> = {
	added: { letter: "A", label: "Added", tone: "text-green-700 dark:text-green-400" },
	modified: { letter: "M", label: "Modified", tone: "text-amber-700 dark:text-amber-400" },
	deleted: { letter: "D", label: "Deleted", tone: "text-red-700 dark:text-red-400" },
	renamed: { letter: "R", label: "Renamed", tone: "text-blue-700 dark:text-blue-400" },
	copied: { letter: "C", label: "Copied", tone: "text-teal-700 dark:text-teal-400" },
};
