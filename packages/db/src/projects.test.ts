import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { connect, Fixtures } from "../test/fixtures";
import { project, setProjectAppIfUnset, updateProjectSetup } from "./index";

const db = connect();
const fixtures = new Fixtures(db);

afterAll(async () => {
	await fixtures.cleanup();
	await db.$client.end();
});

describe("detected app settings", () => {
	it("fills empty fields and never overrides a chosen command or port", async () => {
		const userId = await fixtures.user();
		const projectId = await fixtures.project(userId);

		await setProjectAppIfUnset(db, projectId, { startCommand: "pnpm dev", appPort: 3000 });
		const [first] = await db.select().from(project).where(eq(project.id, projectId));
		expect(first).toMatchObject({ startCommand: "pnpm dev", appPort: 3000 });

		await updateProjectSetup(db, projectId, {
			installCommand: null,
			testCommand: null,
			startCommand: "my-own-command",
			appPort: 4000,
		});
		await setProjectAppIfUnset(db, projectId, { startCommand: "pnpm dev", appPort: 3000 });
		const [second] = await db.select().from(project).where(eq(project.id, projectId));
		expect(second).toMatchObject({ startCommand: "my-own-command", appPort: 4000 });
	});

	it("fills only the missing half", async () => {
		const userId = await fixtures.user();
		const projectId = await fixtures.project(userId);
		await updateProjectSetup(db, projectId, {
			installCommand: null,
			testCommand: null,
			startCommand: "my-own-command",
			appPort: null,
		});

		await setProjectAppIfUnset(db, projectId, { startCommand: "pnpm dev", appPort: 5173 });
		const [row] = await db.select().from(project).where(eq(project.id, projectId));
		expect(row).toMatchObject({ startCommand: "my-own-command", appPort: 5173 });
	});
});
