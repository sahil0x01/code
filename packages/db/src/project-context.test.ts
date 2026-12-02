import { afterAll, describe, expect, it } from "vitest";
import { connect, Fixtures } from "../test/fixtures";
import {
	exportAccountData,
	getProjectContext,
	MAX_CONTEXT_CHARS,
	readSection,
	saveProjectContext,
	updateContextSection,
	writeSection,
} from "./index";

const db = connect();
const fixtures = new Fixtures(db);

afterAll(async () => {
	await fixtures.cleanup();
	await db.$client.end();
});

async function owner() {
	const userId = await fixtures.user();
	return { userId, projectId: await fixtures.project(userId) };
}

describe("the notes document", () => {
	it("adds, replaces and appends a section, keeping the others and their order", () => {
		let doc = writeSection("", "plan", "- ship it");
		doc = writeSection(doc, "overview", "A todo app.");
		expect(doc).toBe("## Overview\n\nA todo app.\n\n## Plan\n\n- ship it\n");

		doc = writeSection(doc, "plan", "- test it", "append");
		expect(readSection(doc, "plan")).toBe("- ship it\n- test it");
		doc = writeSection(doc, "plan", "- done");
		expect(readSection(doc, "plan")).toBe("- done");
		expect(readSection(doc, "overview")).toBe("A todo app.");
	});

	it("keeps the user's standing preferences right after the overview", () => {
		let doc = writeSection("", "plan", "- ship it");
		doc = writeSection(doc, "preferences", "- Deploy to the prefill-vps box with docker compose.");
		doc = writeSection(doc, "overview", "A todo app.");
		expect(doc).toBe(
			"## Overview\n\nA todo app.\n\n## Preferences\n\n- Deploy to the prefill-vps box with docker compose.\n\n## Plan\n\n- ship it\n",
		);
	});

	it("keeps text the user wrote outside the known sections", () => {
		const user = "Intro line.\n\n## Overview\n\nOld.\n\n## My own section\n\nKeep me.\n";
		const doc = writeSection(user, "overview", "New.");
		expect(doc).toContain("Intro line.");
		expect(doc).toContain("## My own section\n\nKeep me.");
		expect(readSection(doc, "overview")).toBe("New.");
	});

	it("removes a section when it is emptied", () => {
		const doc = writeSection(writeSection("", "plan", "x"), "plan", "  ");
		expect(doc).toBe("");
	});
});

describe("project notes", () => {
	it("starts empty and records who saved last", async () => {
		const { projectId } = await owner();
		expect(await getProjectContext(db, projectId)).toMatchObject({ content: "", version: 0, updatedAt: null });

		const saved = await saveProjectContext(db, projectId, "## Overview\n\nA shop.", 0);
		expect(saved).toMatchObject({ ok: true });
		expect(await getProjectContext(db, projectId)).toMatchObject({
			content: "## Overview\n\nA shop.\n",
			updatedBy: "user",
		});

		await updateContextSection(db, projectId, "status", "Checkout works.", "replace");
		expect(await getProjectContext(db, projectId)).toMatchObject({ updatedBy: "agent" });
	});

	it("refuses a save made from an out-of-date page, and offers what is there now", async () => {
		const { projectId } = await owner();
		const first = await saveProjectContext(db, projectId, "mine", 0);
		const version = first.ok ? first.version : -1;
		await updateContextSection(db, projectId, "plan", "- next", "replace");

		const stale = await saveProjectContext(db, projectId, "stale edit", version);
		expect(stale).toMatchObject({ ok: false, reason: "changed" });
		if (!stale.ok && stale.reason === "changed") expect(stale.current.content).toContain("- next");
		expect((await getProjectContext(db, projectId)).content).toContain("mine");
	});

	it("keeps both chats' work when two agents update different sections at once", async () => {
		const { projectId } = await owner();
		await Promise.all([
			updateContextSection(db, projectId, "status", "A done.", "replace"),
			updateContextSection(db, projectId, "plan", "B next.", "replace"),
			updateContextSection(db, projectId, "questions", "C unsure.", "replace"),
		]);
		const { content } = await getProjectContext(db, projectId);
		expect(content).toContain("A done.");
		expect(content).toContain("B next.");
		expect(content).toContain("C unsure.");
	});

	it("refuses text that is too long", async () => {
		const { projectId } = await owner();
		const long = "x".repeat(MAX_CONTEXT_CHARS + 1);
		expect(await saveProjectContext(db, projectId, long, 0)).toMatchObject({ ok: false, reason: "too_long" });
		expect(await updateContextSection(db, projectId, "plan", long, "replace")).toMatchObject({ ok: false, reason: "too_long" });
	});

	it("goes with the account's data export", async () => {
		const { userId, projectId } = await owner();
		await saveProjectContext(db, projectId, "Remember this.", 0);
		const data = await exportAccountData(db, userId);
		expect(JSON.stringify(data)).toContain("Remember this.");
	});
});
