"use client";

import { Braces } from "pixelarticons/react/Braces.js";
import { Code } from "pixelarticons/react/Code.js";
import { File } from "pixelarticons/react/File.js";
import { FileText } from "pixelarticons/react/FileText.js";
import { Folder } from "pixelarticons/react/Folder.js";
import { Hash } from "pixelarticons/react/Hash.js";
import { Image } from "pixelarticons/react/Image.js";
import { Lock } from "pixelarticons/react/Lock.js";
import { Terminal } from "pixelarticons/react/Terminal.js";
import { iconSize } from "@/components/ui/icon-button";
import { PixelChevron } from "@/components/ui/pixel-chevron";
import { fileIcon } from "@/lib/file-icon";
import type { TreeNode } from "@/lib/file-tree";

const glyphs = {
	file: File,
	code: Code,
	braces: Braces,
	hash: Hash,
	text: FileText,
	image: Image,
	lock: Lock,
	terminal: Terminal,
};

type Props = {
	nodes: TreeNode[];
	open: ReadonlySet<string>;
	selected: string | null;
	onToggle: (path: string) => void;
	onSelect: (path: string) => void;
	/** The pointer or keyboard focus reached a file. */
	onWarm: (path: string) => void;
	depth?: number;
};

// Only open folders render their contents, so a large repository stays quick.
export function FileTree({ depth = 0, ...props }: Props) {
	const { nodes, open, selected, onToggle, onSelect, onWarm } = props;
	return (
		<ul>
			{nodes.map((node) => {
				const expanded = node.children !== undefined && open.has(node.path);
				const warm = node.children ? undefined : () => onWarm(node.path);
				const look = node.children ? null : fileIcon(node.name);
				const Glyph = look ? glyphs[look.icon] : Folder;
				return (
					<li key={`${node.children ? "folder" : "file"}:${node.path}`}>
						<button
							type="button"
							aria-expanded={node.children ? expanded : undefined}
							aria-current={selected === node.path && !node.children ? "true" : undefined}
							onClick={() => (node.children ? onToggle(node.path) : onSelect(node.path))}
							title={node.path}
							onPointerEnter={warm}
							onFocus={warm}
							style={{ paddingLeft: `${depth * 0.875 + 0.5}rem` }}
							className="flex w-full items-center gap-1.5 py-1 pr-2 text-left font-mono text-xs text-muted hover:bg-surface hover:text-foreground aria-[current]:bg-surface-2 aria-[current]:text-foreground"
						>
							<span className="flex w-2 shrink-0 justify-center">
								{node.children && <PixelChevron open={expanded} />}
							</span>
							<Glyph
								aria-hidden="true"
								shapeRendering="crispEdges"
								className={`${iconSize} ${look?.tone ?? "text-yellow-600 dark:text-yellow-400"}`}
							/>
							<span className="min-w-0 truncate">{node.name}</span>
						</button>
						{expanded && node.children && (
							<FileTree {...props} nodes={node.children} depth={depth + 1} />
						)}
					</li>
				);
			})}
		</ul>
	);
}
