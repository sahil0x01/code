import { tool } from "ai";
import { z } from "zod";
import { ToolError } from "../errors";

export const TodoItem = z.object({
	content: z.string().min(1).max(200).describe("The step, in the imperative: 'Add the route'."),
	status: z.enum(["pending", "in_progress", "completed"]),
});
export type Todo = z.infer<typeof TodoItem>;

/** The agent's own checklist for the run. Kept here so it survives compaction. */
export type TodoList = {
	get(): Todo[];
	set(items: Todo[]): void;
};

export function createTodoList(): TodoList {
	let items: Todo[] = [];
	return { get: () => items, set: (next) => void (items = next) };
}

const mark = { pending: "[ ]", in_progress: "[~]", completed: "[x]" } as const;

/** The list as text, for the model to be reminded of it. */
export function renderTodos(items: Todo[]) {
	return items.map((item) => `${mark[item.status]} ${item.content}`).join("\n");
}

export function todoTool(list: TodoList) {
	return tool({
		description:
			"Keep a checklist for work with several steps. Send the whole list each time: it replaces " +
			"the last one. Have exactly one item in_progress while you work, and mark an item " +
			"completed as soon as it is done and checked, not later. Add steps you discover, drop " +
			"ones that stopped mattering. Do not use it for a task of one or two steps, and do not " +
			"mark something completed that failed or is only partly done.",
		inputSchema: z.object({ todos: z.array(TodoItem).max(30) }),
		async execute({ todos }) {
			if (todos.filter((item) => item.status === "in_progress").length > 1) {
				throw new ToolError("Only one item can be in_progress at a time.");
			}
			list.set(todos);
			const done = todos.filter((item) => item.status === "completed").length;
			return `Checklist updated (${done} of ${todos.length} done). Carry on with the item in progress.`;
		},
	});
}
