import type { Sandbox } from "@prefill/sandbox";

export type DetectedApp = {
	startCommand: string;
	port: number;
	/** How long to wait for the port. A compiled project builds on its first start. */
	startTimeoutMs?: number;
};

/** What the repository says about how to set up, build, test and run it. Every part may be missing. */
export type Detected = {
	install?: string;
	build?: string;
	test?: string;
	app?: DetectedApp;
};

/** Root files read to find out, by name. Anything missing is simply left out. */
export const PROJECT_FILES = [
	"package.json",
	"pnpm-lock.yaml",
	"yarn.lock",
	"bun.lock",
	"bun.lockb",
	"Cargo.toml",
	"src/main.rs",
	"go.mod",
	"main.go",
	"requirements.txt",
	"pyproject.toml",
	"uv.lock",
	"manage.py",
	"app.py",
	"main.py",
	"Gemfile",
	"composer.json",
	"pom.xml",
	"build.gradle",
	"build.gradle.kts",
	"mix.exs",
	"index.html",
] as const;

export type ProjectFiles = Partial<Record<(typeof PROJECT_FILES)[number], string>> & {
	/** The .csproj files, by name. */
	csproj?: string[];
};

const SECOND = 1000;
const QUICK_START = 90 * SECOND;
// A first start compiles. Stays under the 14 minutes a single command can run.
const COMPILED_START = 10 * 60 * SECOND;

/** How long to wait for a start command, by what it runs: compiled languages build on first start. */
export const startTimeoutFor = (command: string) =>
	/\b(cargo|go run|mvn|gradle|gradlew|dotnet|mix|sbt|swift|stack|cabal|make|cmake|bazel)\b/.test(command)
		? COMPILED_START
		: QUICK_START;

const validPort = (port: number) => Number.isInteger(port) && port >= 1024 && port <= 65535;
const BIND_ADDRESS = /(?:0\.0\.0\.0|127\.0\.0\.1|localhost|\[::1?\]):(\d{2,5})\b/;
// Go listens on ":8080" as often as on a full address.
const GO_LISTEN = /Listen(?:AndServe)?\(\s*"[^"]*:(\d{2,5})"/;
const portIn = (text: string | undefined, pattern = BIND_ADDRESS) => {
	const port = Number(pattern.exec(text ?? "")?.[1] ?? BIND_ADDRESS.exec(text ?? "")?.[1]);
	return validPort(port) ? port : undefined;
};
const mentions = (text: string | undefined, word: string) => (text ?? "").toLowerCase().includes(word);

// Where a Node framework listens when nothing says otherwise.
const NODE_FRAMEWORKS: [dependency: string, port: number][] = [
	["next", 3000],
	["nuxt", 3000],
	["react-scripts", 3000],
	["astro", 4321],
	["@sveltejs/kit", 5173],
	["@remix-run/dev", 5173],
	["vite", 5173],
	["express", 3000],
	["fastify", 3000],
	["hono", 3000],
	["koa", 3000],
];
const PORT_IN_SCRIPT = /(?:--port[= ]|-p |PORT=)(\d{2,5})\b/;

function node(files: ProjectFiles): Detected | null {
	if (!files["package.json"]) return null;
	let pkg: { scripts?: Record<string, unknown>; dependencies?: object; devDependencies?: object };
	try {
		pkg = Object(JSON.parse(files["package.json"]));
	} catch {
		return null;
	}
	const manager = files["pnpm-lock.yaml"] !== undefined
		? "pnpm"
		: files["yarn.lock"] !== undefined
			? "yarn"
			: files["bun.lock"] !== undefined || files["bun.lockb"] !== undefined
				? "bun"
				: "npm";
	const scripts = pkg.scripts ?? {};
	const has = (name: string) => typeof scripts[name] === "string";
	const found: Detected = {
		install: manager === "npm" ? "npm install" : `${manager} install`,
		...(has("build") && { build: `${manager} run build` }),
		...(has("test") && { test: manager === "npm" ? "npm test" : `${manager} test` }),
	};
	const name = has("dev") ? "dev" : has("start") ? "start" : null;
	const dependencies = { ...pkg.dependencies, ...pkg.devDependencies };
	const framework = NODE_FRAMEWORKS.find(([dependency]) => dependency in dependencies);
	// Any dev/start script may be a server; a known framework gives its port, otherwise 3000.
	if (name) {
		const fromScript = Number(PORT_IN_SCRIPT.exec(String(scripts[name]))?.[1]);
		found.app = {
			startCommand: `${manager} run ${name}`,
			port: validPort(fromScript) ? fromScript : (framework?.[1] ?? 3000),
			startTimeoutMs: QUICK_START,
		};
	}
	return found;
}

/** A plain HTML site with no framework: Python's server is already in the sandbox. */
function staticSite(files: ProjectFiles): Detected | null {
	if (files["index.html"] === undefined) return null;
	return {
		app: {
			startCommand: "python3 -m http.server 8000 --bind 127.0.0.1",
			port: 8000,
			startTimeoutMs: QUICK_START,
		},
	};
}

function rust(files: ProjectFiles): Detected | null {
	if (files["Cargo.toml"] === undefined) return null;
	const port = portIn(files["src/main.rs"]);
	return {
		install: "cargo fetch",
		build: "cargo build",
		test: "cargo test",
		// A program that binds an address is a server; anything else is a tool with nothing to open.
		...(port && { app: { startCommand: "cargo run", port, startTimeoutMs: COMPILED_START } }),
	};
}

function go(files: ProjectFiles): Detected | null {
	if (files["go.mod"] === undefined) return null;
	const port = portIn(files["main.go"], GO_LISTEN);
	return {
		install: "go mod download",
		build: "go build ./...",
		test: "go test ./...",
		...(port && { app: { startCommand: "go run .", port, startTimeoutMs: COMPILED_START } }),
	};
}

function python(files: ProjectFiles): Detected | null {
	const deps = `${files["requirements.txt"] ?? ""}\n${files["pyproject.toml"] ?? ""}`;
	if (!files["requirements.txt"] && !files["pyproject.toml"] && files["manage.py"] === undefined) return null;
	const install = files["uv.lock"] !== undefined
		? "uv sync"
		: mentions(files["pyproject.toml"], "[tool.poetry")
			? "poetry install"
			: files["requirements.txt"] !== undefined
				? "pip install -r requirements.txt"
				: "pip install -e .";
	const found: Detected = { install, ...(mentions(deps, "pytest") && { test: "pytest" }) };
	const quick = (startCommand: string, port: number): DetectedApp => ({ startCommand, port, startTimeoutMs: QUICK_START });
	if (files["manage.py"] !== undefined) {
		found.test = "python manage.py test";
		found.app = quick("python manage.py runserver 0.0.0.0:8000", 8000);
		return found;
	}
	for (const file of ["main", "app"] as const) {
		const source = files[`${file}.py`];
		if (!source) continue;
		const fastapi = /(\w+)\s*=\s*FastAPI\(/.exec(source);
		if (fastapi) {
			found.app = quick(`uvicorn ${file}:${fastapi[1]} --host 0.0.0.0 --port 8000`, 8000);
			break;
		}
		if (/\bFlask\(/.test(source)) {
			found.app = quick(`flask --app ${file} run --host 0.0.0.0 --port 5000`, 5000);
			break;
		}
	}
	return found;
}

function ruby(files: ProjectFiles): Detected | null {
	if (files.Gemfile === undefined) return null;
	return {
		install: "bundle install",
		...(mentions(files.Gemfile, "rails") && {
			test: "bin/rails test",
			app: { startCommand: "bin/rails server -b 0.0.0.0 -p 3000", port: 3000, startTimeoutMs: QUICK_START },
		}),
	};
}

function php(files: ProjectFiles): Detected | null {
	if (files["composer.json"] === undefined) return null;
	const laravel = mentions(files["composer.json"], "laravel/framework");
	return {
		install: "composer install",
		...(laravel && {
			test: "php artisan test",
			app: { startCommand: "php artisan serve --host=0.0.0.0 --port=8000", port: 8000, startTimeoutMs: QUICK_START },
		}),
	};
}

function java(files: ProjectFiles): Detected | null {
	const gradle = files["build.gradle.kts"] ?? files["build.gradle"];
	if (files["pom.xml"] !== undefined) {
		const spring = mentions(files["pom.xml"], "spring-boot");
		return {
			install: "mvn -q dependency:resolve",
			build: "mvn -q package -DskipTests",
			test: "mvn test",
			...(spring && { app: { startCommand: "mvn -q spring-boot:run", port: 8080, startTimeoutMs: COMPILED_START } }),
		};
	}
	if (gradle !== undefined) {
		const spring = mentions(gradle, "spring-boot") || mentions(gradle, "springframework.boot");
		return {
			build: "./gradlew build -x test",
			test: "./gradlew test",
			...(spring && { app: { startCommand: "./gradlew bootRun", port: 8080, startTimeoutMs: COMPILED_START } }),
		};
	}
	return null;
}

function dotnet(files: ProjectFiles): Detected | null {
	if (!files.csproj?.length) return null;
	const web = files.csproj.some((text) => text.includes("Microsoft.NET.Sdk.Web"));
	return {
		install: "dotnet restore",
		build: "dotnet build",
		test: "dotnet test",
		...(web && {
			app: { startCommand: "dotnet run --urls http://0.0.0.0:5000", port: 5000, startTimeoutMs: COMPILED_START },
		}),
	};
}

function elixir(files: ProjectFiles): Detected | null {
	if (files["mix.exs"] === undefined) return null;
	return {
		install: "mix deps.get",
		build: "mix compile",
		test: "mix test",
		...(mentions(files["mix.exs"], "phoenix") && {
			app: { startCommand: "mix phx.server", port: 4000, startTimeoutMs: COMPILED_START },
		}),
	};
}

const LANGUAGES = [node, rust, go, python, ruby, php, java, dotnet, elixir, staticSite];

/** What the repository says about how to set it up, build, test and run it. Null when it says nothing. */
export function detectProject(files: ProjectFiles): Detected | null {
	const found = LANGUAGES.map((language) => language(files)).filter((result) => result !== null);
	// A repository with a web app in it is described by that part; otherwise by the first language.
	return found.find((result) => result.app) ?? found[0] ?? null;
}

const MARK = "@@FILE ";

async function readFiles(sandbox: Sandbox): Promise<ProjectFiles> {
	const names = PROJECT_FILES.join(" ");
	const script = `for f in ${names} *.csproj; do if [ -f "$f" ]; then echo "${MARK}$f"; head -c 100000 "$f"; echo; fi; done`;
	const result = await sandbox.exec(script, { timeoutMs: 10_000 });
	const files: ProjectFiles = {};
	if (result.exitCode !== 0) return files;
	for (const part of result.stdout.split(`${MARK}`).slice(1)) {
		const newline = part.indexOf("\n");
		const name = part.slice(0, newline);
		const text = part.slice(newline + 1);
		if (name.endsWith(".csproj")) files.csproj = [...(files.csproj ?? []), text];
		else if ((PROJECT_FILES as readonly string[]).includes(name)) {
			files[name as (typeof PROJECT_FILES)[number]] = text;
		}
	}
	return files;
}

/**
 * Looks in the checked-out workspace. A guess only: a wrong one ends as a note on the proof
 * or a command the agent reads and corrects, never a failed run.
 */
export async function findProject(sandbox: Sandbox): Promise<Detected | null> {
	try {
		return detectProject(await readFiles(sandbox));
	} catch {
		return null;
	}
}

/** The commands as one short note for the agent. Empty when nothing was found. */
export function describeDetected(found: Detected | null) {
	if (!found) return "";
	const parts = [
		found.install && `set up: \`${found.install}\``,
		found.build && `build: \`${found.build}\``,
		found.test && `test: \`${found.test}\``,
		found.app && `run: \`${found.app.startCommand}\` (port ${found.app.port})`,
	].filter(Boolean);
	if (parts.length === 0) return "";
	return `Read from the repository's files, not set by the user, so check them against its README or AGENTS.md before relying on one: ${parts.join("; ")}.`;
}
