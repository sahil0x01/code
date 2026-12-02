import type { Sandbox } from "@prefill/sandbox";
import { backgroundTools } from "./background";
import { bashTool } from "./bash";
import { type Diagnose, syntaxCheck } from "./diagnostics";
import { editTool, multiEditTool } from "./edit";
import { createFileLock } from "./file-lock";
import { createFileState } from "./file-state";
import { globTool } from "./glob";
import { grepTool } from "./grep";
import { listTool } from "./list";
import { readTool } from "./read";
import { createTodoList, type TodoList, todoTool } from "./todo";
import { writeTool } from "./write";

export { bashTool, editTool, globTool, grepTool, listTool, multiEditTool, readTool, writeTool };
export { backgroundTools } from "./background";
export { createTodoList, renderTodos, type Todo, type TodoList } from "./todo";

export type ToolsOptions = {
	sandbox: Sandbox;
	/** Added to every command the bash tool runs. */
	env?: Record<string, string>;
	/** The model can look at an image a tool gives it. */
	images?: boolean;
	/** The agent's checklist. One is made when left out. */
	todos?: TodoList;
	/** Refuse to change a file the model has not read, or that changed since. On unless false. */
	requireRead?: boolean;
	/** Checks a file after each change. A quick syntax check unless given. */
	diagnose?: Diagnose;
	/** Gets what a bash command prints while it runs. */
	onOutput?: (text: string) => void;
};

export function createTools({ sandbox, env, images, todos, requireRead = true, diagnose, onOutput }: ToolsOptions) {
	const lock = createFileLock(sandbox.workdir);
	const state = requireRead ? createFileState(sandbox.workdir) : undefined;
	const check = diagnose ?? syntaxCheck(sandbox);
	return {
		list: listTool(sandbox),
		read: readTool(sandbox, { images, state }),
		grep: grepTool(sandbox),
		glob: globTool(sandbox),
		edit: editTool(sandbox, lock, state, check),
		multi_edit: multiEditTool(sandbox, lock, state, check),
		write: writeTool(sandbox, lock, state, check),
		bash: bashTool(sandbox, env, onOutput),
		...backgroundTools(sandbox, env),
		todo: todoTool(todos ?? createTodoList()),
	};
}

export type AgentTools = ReturnType<typeof createTools>;
