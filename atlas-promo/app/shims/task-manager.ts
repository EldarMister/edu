type Task = (body: { data: unknown; error: null; executionInfo: object }) => unknown;
const tasks = new Map<string, Task>();
export const defineTask = (name: string, task: Task) => { tasks.set(name, task); };
export const isTaskDefined = (name: string) => tasks.has(name);
export const isTaskRegisteredAsync = async (name: string) => tasks.has(name);
export const unregisterTaskAsync = async () => undefined;
export function runTask(name: string, data: unknown) {
  void Promise.resolve(tasks.get(name)?.({ data, error: null, executionInfo: { taskName: name, eventId: String(Date.now()) } })).catch(error => console.error(error));
}
