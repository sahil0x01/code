import { describe, expect, it } from "vitest";
import { fileIcon } from "./file-icon";

describe("fileIcon", () => {
	it("reads the extension, whatever its case", () => {
		expect(fileIcon("app.TS").icon).toBe("code");
		expect(fileIcon("styles.css").icon).toBe("hash");
		expect(fileIcon("logo.svg").icon).toBe("image");
		expect(fileIcon("package.json").icon).toBe("braces");
	});

	it("prefers a well known name to its extension", () => {
		expect(fileIcon("pnpm-lock.yaml").icon).toBe("lock");
		expect(fileIcon("Dockerfile").icon).toBe("terminal");
		expect(fileIcon(".env.local").icon).toBe("lock");
	});

	it("uses a plain file for anything else", () => {
		expect(fileIcon("notes.unknown").icon).toBe("file");
		expect(fileIcon("constructor").icon).toBe("file");
	});
});
