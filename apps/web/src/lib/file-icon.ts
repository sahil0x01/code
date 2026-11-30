export type FileKind = "file" | "code" | "braces" | "hash" | "text" | "image" | "lock" | "terminal";

export type FileIcon = { icon: FileKind; /** Class names for its colour. */ tone: string };

// Every class name is written out whole, because Tailwind finds them by reading the source.
const blue = "text-blue-600 dark:text-blue-400";
const yellow = "text-yellow-600 dark:text-yellow-400";
const orange = "text-orange-600 dark:text-orange-400";
const purple = "text-purple-600 dark:text-purple-400";
const green = "text-green-600 dark:text-green-400";
const red = "text-red-600 dark:text-red-400";
const cyan = "text-cyan-600 dark:text-cyan-400";
const grey = "text-subtle";

const code = (tone: string): FileIcon => ({ icon: "code", tone });
const plain: FileIcon = { icon: "file", tone: grey };
const data: FileIcon = { icon: "braces", tone: yellow };
const style: FileIcon = { icon: "hash", tone: purple };
const doc: FileIcon = { icon: "text", tone: cyan };
const image: FileIcon = { icon: "image", tone: green };
const shell: FileIcon = { icon: "terminal", tone: green };
const lock: FileIcon = { icon: "lock", tone: grey };
const secret: FileIcon = { icon: "lock", tone: yellow };

const groups: [FileIcon, string[]][] = [
	[code(blue), ["ts", "tsx", "mts", "cts", "py", "go", "c", "h", "cpp", "hpp", "cs", "dart"]],
	[code(yellow), ["js", "jsx", "mjs", "cjs"]],
	[code(orange), ["html", "htm", "xml", "vue", "svelte", "astro", "rs", "swift", "java"]],
	[code(red), ["rb", "php", "kt", "scala", "sql"]],
	[data, ["json", "jsonc", "yaml", "yml", "toml", "ini", "csv"]],
	[style, ["css", "scss", "sass", "less"]],
	[doc, ["md", "mdx", "txt", "rst"]],
	[image, ["png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "ico"]],
	[shell, ["sh", "bash", "zsh", "fish", "ps1"]],
	[lock, ["lock", "lockb"]],
];

const byExtension = new Map(groups.flatMap(([icon, names]) => names.map((name) => [name, icon] as const)));

// Whole names that say more than the extension does.
const byName = new Map<string, FileIcon>([
	["dockerfile", shell],
	["makefile", shell],
	["license", doc],
	["pnpm-lock.yaml", lock],
	["package-lock.json", lock],
]);

/** The icon for a file, from its name. */
export function fileIcon(name: string): FileIcon {
	const lower = name.toLowerCase();
	if (lower === ".env" || lower.startsWith(".env.")) return secret;
	const extension = lower.slice(lower.lastIndexOf(".") + 1);
	return byName.get(lower) ?? byExtension.get(extension) ?? plain;
}
