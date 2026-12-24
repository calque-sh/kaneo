// After Kaneo's own route answers, does an immediate local read hold the write?
import {
  browser,
  openBoard,
  organization,
  projects,
  signIn,
} from "./check.mjs";
const chrome = await browser();
try {
  const page = await signIn(chrome, "ada");
  await openBoard(page, "Apollo");
  console.log(
    await page.evaluate(
      async ([o, p, rounds]) => {
        const { readBoard } = await import("/src/calque/board.ts");
        const { default: update } =
          await import("/src/fetchers/task/update-task-title.ts");
        const titleOf = async (id) => {
          const board = await readBoard(o, p);
          return [...board.columns, { tasks: board.plannedTasks ?? [] }]
            .flatMap((c) => c.tasks)
            .find((t) => t.id === id)?.title;
        };
        const board = await readBoard(o, p);
        const tasks = board.columns[0].tasks.slice(0, rounds);
        const late = [];
        const answered = [];
        for (const task of tasks) {
          const title = `${task.title.split(" #")[0]} #${Date.now() % 100000}`;
          const sent = performance.now();
          await update(task.id, { ...task, title });
          const t = performance.now();
          answered.push(t - sent);
          if ((await titleOf(task.id)) === title) {
            late.push(0);
            continue;
          }
          while ((await titleOf(task.id)) !== title)
            if (performance.now() - t > 3000) break;
          late.push(performance.now() - t);
        }
        const stale = late.filter(Boolean).sort((a, b) => a - b);
        return {
          rounds: tasks.length,
          stale: stale.length,
          medianLateMs: stale[stale.length >> 1],
          maxLateMs: stale.at(-1),
          routeMs: answered.sort((a, b) => a - b)[answered.length >> 1],
        };
      },
      [organization, projects[0].id, 60],
    ),
  );
} finally {
  await chrome.close();
}
