import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
	esbuild: { jsx: "automatic" },
	test: {
		// Packages run in parallel and share this cache, which made runs fail at random.
		fsModuleCache: false,
		include: ["src/**/*.test.ts"],
	},
});
