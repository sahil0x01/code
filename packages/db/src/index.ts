import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export function createDb(connectionString: string) {
	const pool = new Pool({ connectionString });
	return drizzle(pool, { schema });
}

export type Db = ReturnType<typeof createDb>;

export * from "./account";
export * from "./attachments";
export * from "./browser";
export * from "./chats";
export * from "./connections";
export * from "./credits";
export * from "./inbox";
export * from "./installations";
export * from "./invites";
export * from "./jobs";
export * from "./merge";
export * from "./preferences";
export * from "./projects";
export * from "./questions";
export * from "./recordings";
export * from "./chat-plan";
export * from "./context-format";
export * from "./project-context";
export * from "./runs";
export * from "./schema";
export * from "./skills";
export * from "./stats";
