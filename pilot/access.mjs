// What one member's page holds as tasks, links and access move.
import {
  browser,
  openBoard,
  organization,
  projects,
  signIn,
  sql,
} from "./check.mjs";

const api = "http://localhost:1337/api";
const [apollo, borealis] = projects;
const chrome = await browser();
const results = [];

async function timed(what, seen) {
  const from = Date.now();
  while (!(await seen())) {
    if (Date.now() - from > 60_000) {
      results.push(`${what}: NOT SEEN`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  results.push(`${what}: ${Date.now() - from} ms`);
}

try {
  const [ada, bob] = await Promise.all(
    ["ada", "bob"].map((name) => signIn(chrome, name)),
  );
  let loads = 0;
  const refused = {};
  bob.removeAllListeners("console");
  bob.on("response", (response) => {
    if (response.status() < 400) return;
    const { port, pathname } = new URL(response.url());
    const key = `${response.status()} ${port} ${pathname.replace(/[A-Za-z0-9]{20,}/g, ":id")}`;
    refused[key] = (refused[key] ?? 0) + 1;
  });
  bob.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/v1/artifact")) loads += 1;
  });
  const call = async (method, path, data) => {
    const response = await ada.context().request[method](`${api}${path}`, {
      headers: { origin: "http://localhost:5173" },
      data,
    });
    if (!response.ok())
      throw new Error(
        `${path} ${response.status()} ${(await response.text()).slice(0, 300)}`,
      );
    return response.json().catch(() => undefined);
  };
  const bobId = sql("SELECT id FROM \"user\" WHERE email='bob@example.test'");
  const access = (count) =>
    call("put", `/workspace/${organization}/members/${bobId}/project-access`, {
      projectAccess: "selected",
      projectIds: projects.slice(0, count).map((project) => project.id),
    });
  const read = (table) =>
    bob.evaluate(
      async ([workspace, table]) => {
        const hook = await fetch("/src/calque/board.ts");
        const url = /\/src\/calque\/client\.ts[^"]*/.exec(await hook.text())[0];
        const { workspaceClient } = await import(url);
        const rows = workspaceClient(workspace)
          .db[table].query()
          .run({ maxRows: 10_000, maxBytes: 16 * 1024 * 1024 })
          .catch((error) => {
            if (error instanceof TypeError) throw error;
            return [];
          });
        // A page whose rows were taken down holds none, and its query waits.
        const none = new Promise((resolve) => setTimeout(resolve, 1_000, []));
        return Promise.race([rows, none]);
      },
      [organization, table],
    );
  const holds = async (project) =>
    (await read("task")).some((task) => task.project_id === project.id);
  const holdsTask = async (id) =>
    (await read("task")).some((task) => task.id === id);
  const moves = async (what, act, seen) => {
    const before = loads;
    await act();
    await timed(what, seen);
    results.push(`  artifacts loaded for it: ${loads - before}`);
  };
  const first = (project) =>
    sql(
      `SELECT id FROM task WHERE project_id='${project.id}' ORDER BY number LIMIT 1`,
    );

  sql(`DELETE FROM task_relation`);
  await access(1);
  await openBoard(bob, "Apollo");
  await timed("Apollo held", () => holds(apollo));
  results.push(`  artifacts loaded for it: ${loads}`);

  const here = first(apollo);
  const there = first(borealis);
  for (const [sourceTaskId, targetTaskId, way] of [
    [here, there, "to"],
    [there, here, "from"],
  ]) {
    const link = await call("post", "/task-relation", {
      sourceTaskId,
      targetTaskId,
      relationType: way === "to" ? "blocks" : "related",
    });
    await timed(`link ${way} a hidden project, its end held`, async () =>
      (await read("task_link")).some(
        (end) => end.relation_id === link.id && end.task_id === here,
      ),
    );
  }
  const ends = await read("task_link");
  results.push(
    `ends held: ${ends.length}, of another project: ${ends.filter((end) => end.scope_id !== apollo.id).length}`,
  );

  await moves(
    "task moved in, held",
    () =>
      call("put", `/task/move/${there}`, { destinationProjectId: apollo.id }),
    () => holdsTask(there),
  );
  await timed(
    "both ends of its two links held",
    async () => (await read("task_link")).length === 4,
  );
  await moves(
    "task moved out, gone",
    () =>
      call("put", `/task/move/${there}`, { destinationProjectId: borealis.id }),
    async () => !(await holdsTask(there)),
  );
  await timed(
    "the ends it took gone",
    async () => (await read("task_link")).length === 2,
  );

  await access(2);
  await timed("given Borealis, held", () => holds(borealis));
  await access(1);
  await timed(
    "Borealis taken away, gone",
    async () => (await holds(apollo)) && !(await holds(borealis)),
  );

  await call("post", "/auth/organization/remove-member", {
    memberIdOrEmail: "bob@example.test",
    organizationId: organization,
  });
  await timed(
    "removed from the workspace, all gone",
    async () => (await read("task")).length === 0,
  );
  results.push(`refused: ${JSON.stringify(refused, null, 1)}`);
} finally {
  sql(`DELETE FROM task_relation;
    INSERT INTO workspace_member (id, workspace_id, user_id, role, joined_at)
    SELECT 'pilot-bob', '${organization}', id, 'member', now() FROM "user"
    WHERE email='bob@example.test'
    AND NOT EXISTS (SELECT 1 FROM workspace_member m WHERE m.user_id="user".id
                    AND m.workspace_id='${organization}');`);
  console.log(results.join("\n"));
  await chrome.close();
}
