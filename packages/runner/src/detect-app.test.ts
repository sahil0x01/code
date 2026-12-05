import { describe, expect, it } from "vitest";
import { describeDetected, detectProject, startTimeoutFor } from "./detect-app";
import { capPerFile, diffCommand } from "./proof";

const pkg = (scripts: object, dependencies: object) => JSON.stringify({ scripts, dependencies });
const MINUTE = 60_000;

describe("detectProject: Node", () => {
	it("reads a Next.js app and its package manager", () => {
		const found = detectProject({
			"package.json": pkg({ dev: "next dev", build: "next build", test: "vitest" }, { next: "15" }),
			"pnpm-lock.yaml": "",
		});
		expect(found).toEqual({
			install: "pnpm install",
			build: "pnpm run build",
			test: "pnpm test",
			app: { startCommand: "pnpm run dev", port: 3000, startTimeoutMs: 90_000 },
		});
	});

	it("takes the port the script names over the framework default", () => {
		expect(detectProject({ "package.json": pkg({ dev: "vite --port 4100" }, { vite: "6" }) })?.app?.port).toBe(4100);
		expect(detectProject({ "package.json": pkg({ dev: "vite" }, { vite: "6" }) })?.app?.port).toBe(5173);
	});

	it("finds commands but no app for a library", () => {
		const found = detectProject({ "package.json": pkg({ build: "tsc", test: "vitest" }, { zod: "4" }) });
		expect(found?.app).toBeUndefined();
		expect(found?.build).toBe("npm run build");
		expect(detectProject({ "package.json": "not json" })).toBeNull();
	});

	it("treats any start script as a possible app, and a plain index.html as a static site", () => {
		expect(detectProject({ "package.json": pkg({ start: "node server.js" }, {}) })?.app).toMatchObject({
			startCommand: "npm run start",
			port: 3000,
		});
		expect(detectProject({ "index.html": "<h1>Hello</h1>" })?.app?.startCommand).toContain("http.server");
	});
});

describe("detectProject: compiled languages wait for the first build", () => {
	it("Rust: a server is found by the address it binds", () => {
		const found = detectProject({
			"Cargo.toml": "",
			"src/main.rs": 'let listener = TcpListener::bind("0.0.0.0:3000").await?;',
		});
		expect(found).toMatchObject({ build: "cargo build", test: "cargo test" });
		expect(found?.app).toEqual({ startCommand: "cargo run", port: 3000, startTimeoutMs: 10 * MINUTE });
	});

	it("Rust: a tool that binds nothing has commands and no app", () => {
		const found = detectProject({ "Cargo.toml": "", "src/main.rs": 'fn main() { println!("hi"); }' });
		expect(found?.build).toBe("cargo build");
		expect(found?.app).toBeUndefined();
	});

	it("Go: reads the port from ListenAndServe", () => {
		const found = detectProject({ "go.mod": "", "main.go": 'http.ListenAndServe(":8081", nil)' });
		expect(found?.app).toEqual({ startCommand: "go run .", port: 8081, startTimeoutMs: 10 * MINUTE });
	});

	it("Java: Spring Boot with Maven or Gradle", () => {
		expect(detectProject({ "pom.xml": "<artifactId>spring-boot-starter-web</artifactId>" })?.app?.startCommand).toBe(
			"mvn -q spring-boot:run",
		);
		expect(detectProject({ "build.gradle.kts": 'id("org.springframework.boot")' })?.app?.startCommand).toBe(
			"./gradlew bootRun",
		);
		expect(detectProject({ "pom.xml": "<artifactId>junit</artifactId>" })?.app).toBeUndefined();
	});

	it(".NET: only a web project is an app", () => {
		const web = detectProject({ csproj: ['<Project Sdk="Microsoft.NET.Sdk.Web">'] });
		expect(web?.app?.port).toBe(5000);
		expect(detectProject({ csproj: ['<Project Sdk="Microsoft.NET.Sdk">'] })?.app).toBeUndefined();
	});
});

describe("detectProject: other languages", () => {
	it("Python: Django, FastAPI and Flask", () => {
		expect(detectProject({ "manage.py": "", "requirements.txt": "django" })?.app?.port).toBe(8000);
		const fastapi = detectProject({ "requirements.txt": "fastapi\npytest", "main.py": "api = FastAPI()" });
		expect(fastapi?.app?.startCommand).toContain("uvicorn main:api");
		expect(fastapi).toMatchObject({ install: "pip install -r requirements.txt", test: "pytest" });
		expect(detectProject({ "requirements.txt": "flask", "app.py": "app = Flask(__name__)" })?.app?.port).toBe(5000);
		expect(detectProject({ "requirements.txt": "requests" })?.app).toBeUndefined();
	});

	it("Ruby, PHP and Elixir frameworks", () => {
		expect(detectProject({ Gemfile: "gem 'rails'" })?.app?.port).toBe(3000);
		expect(detectProject({ "composer.json": '{"require":{"laravel/framework":"^11"}}' })?.app?.port).toBe(8000);
		expect(detectProject({ "mix.exs": "{:phoenix, \"~> 1.7\"}" })?.app?.startCommand).toBe("mix phx.server");
	});

	it("says nothing for a repository it does not know", () => {
		expect(detectProject({})).toBeNull();
	});
});

describe("start timeout and hints", () => {
	it("waits longer for commands that compile", () => {
		expect(startTimeoutFor("cargo run")).toBe(10 * MINUTE);
		expect(startTimeoutFor("./gradlew bootRun")).toBe(10 * MINUTE);
		expect(startTimeoutFor("npm run dev")).toBe(90_000);
	});

	it("tells the agent what was read, and that it is a guess", () => {
		const text = describeDetected(detectProject({ "Cargo.toml": "", "src/main.rs": 'bind("0.0.0.0:3000")' }));
		expect(text).toContain("`cargo build`");
		expect(text).toContain("port 3000");
		expect(text).toContain("not set by the user");
		expect(describeDetected(null)).toBe("");
	});
});

describe("proof diff", () => {
	it("leaves out lockfiles, databases and minified files, at any depth", () => {
		const command = diffCommand("abc123");
		for (const glob of ["**/*.lock", "**/*.db", "**/*.min.js", "**/vendor/**"]) {
			expect(command).toContain(`:(exclude,glob)${glob}`);
		}
	});

	it("cuts one huge file so the others still fit", () => {
		const big = `diff --git a/a.js b/a.js\n${"x".repeat(5000)}\n`;
		const small = "diff --git a/b.rs b/b.rs\n+let x = 1;\n";
		const out = capPerFile(big + small);
		expect(out.length).toBeLessThan(2000);
		expect(out).toContain("+let x = 1;");
		expect(out).toContain("more characters");
	});
});
