import { describe, expect, it } from "vitest";
import { sessionOf } from "./models";

describe("sessionOf", () => {
	it("is stable for a chat, differs between chats, and does not reveal the chat id", () => {
		const chat = "93eab245-0985-463a-a871-2c0d88bf4a11";
		expect(sessionOf(chat)).toBe(sessionOf(chat));
		expect(sessionOf(chat)).not.toBe(sessionOf("c3445ba2-9468-4ff2-bc8c-6a45da7676d3"));
		expect(sessionOf(chat)).toMatch(/^[0-9a-f]{32}$/);
		expect(sessionOf(chat)).not.toContain("93eab245");
	});
});
