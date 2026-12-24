// Does one board, read by several queries, ever mix two commits?
import { spawn } from "node:child_process";
import {
  browser,
  openBoard,
  organization,
  projects,
  signIn,
  sql,
} from "./check.mjs";
const project = projects[0].id;
const [task, label] = sql(
  `SELECT t.id, l.id FROM task t JOIN label l ON l.task_id = t.id WHERE t.project_id = '${project}' ORDER BY t.position LIMIT 1`,
).split("|");
const old = sql(
  `SELECT t.title || '|' || l.name FROM task t, label l WHERE t.id='${task}' AND l.id='${label}'`,
).split("|");
const chrome = await browser();
let writer;
try {
  const page = await signIn(chrome, "ada");
  await openBoard(page, "Apollo");
  writer = spawn(
    "docker",
    [
      "exec",
      "-i",
      process.env.PILOT_DATABASE ?? "kaneo-on-calque-pg",
      "psql",
      "-U",
      "postgres",
      "kaneo",
      "-qAt",
    ],
    { stdio: ["pipe", "ignore", "inherit"] },
  );
  writer.stdin.write(
    Array.from(
      { length: 1500 },
      (_, n) =>
        `BEGIN; UPDATE task SET title='n${n}' WHERE id='${task}'; UPDATE label SET name='n${n}' WHERE id='${label}'; COMMIT; SELECT pg_sleep(0.01);`,
    ).join("\n"),
  );
  console.log(
    await page.evaluate(
      async ([o, p, id]) => {
        const { readBoard } = await import("/src/calque/board.ts");
        const seen = new Set();
        let reads = 0,
          torn = 0;
        const until = performance.now() + 12000;
        while (performance.now() < until) {
          const b = await readBoard(o, p);
          const t = b.columns.flatMap((c) => c.tasks).find((x) => x.id === id);
          reads++;
          seen.add(t.title);
          if (t.title !== t.labels[0].name && t.title.startsWith("n")) torn++;
        }
        return { reads, distinct: seen.size, torn };
      },
      [organization, project, task],
    ),
  );
} finally {
  writer?.stdin.end();
  writer?.kill();
  await chrome.close();
  sql(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE query LIKE '%pg_sleep(0.01)%' AND pid<>pg_backend_pid(); UPDATE task SET title='${old[0]}' WHERE id='${task}'; UPDATE label SET name='${old[1]}' WHERE id='${label}';`,
  );
}
