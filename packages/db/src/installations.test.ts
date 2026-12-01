import { randomInt } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { connect, Fixtures } from "../test/fixtures";
import { installation, linkInstallation, listInstallations } from "./index";

const db = connect();
const fixtures = new Fixtures(db);

afterAll(async () => {
	await fixtures.cleanup();
	await db.$client.end();
});

const values = (id: number, userId: string) => ({
	id,
	userId,
	accountId: randomInt(1, 2 ** 40),
	accountLogin: "sam",
	accountType: "User" as const,
	repositorySelection: "all" as const,
});

describe("linkInstallation", () => {
	it("saves an installation nobody has", async () => {
		const userId = await fixtures.user();
		const id = randomInt(1, 2 ** 40);
		expect(await linkInstallation(db, values(id, userId))).toBe(true);
		expect((await listInstallations(db, userId)).map((i) => i.id)).toEqual([id]);
	});

	it("never moves one that is already saved", async () => {
		const owner = await fixtures.user();
		const other = await fixtures.user();
		const id = randomInt(1, 2 ** 40);
		await linkInstallation(db, values(id, owner));
		expect(await linkInstallation(db, values(id, other))).toBe(false);
		const [row] = await db.select({ userId: installation.userId }).from(installation).where(eq(installation.id, id));
		expect(row?.userId).toBe(owner);
	});
});
