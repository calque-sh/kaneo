// Fills the pilot through Kaneo's own API: Ada owns a workspace of three
// projects, Bob sees one of them. Then writes TASKS tasks with SQL.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const api = "http://localhost:1337/api",
  origin = "http://localhost:5173";
const tasks = Number(process.env.TASKS ?? 1500);
const password = "pilot-pass-1";
async function call(cookie, method, path, body) {
  const response = await fetch(api + path, {
    method,
    headers: {
      origin,
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok)
    throw new Error(
      `${method} ${path}: ${response.status} ${text.slice(0, 300)}`,
    );
  return {
    cookie: response.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; "),
    body: text ? JSON.parse(text) : null,
  };
}
async function user(name) {
  const email = `${name.toLowerCase()}@example.test`;
  const signedIn = await call("", "POST", "/auth/sign-in/email", {
    email,
    password,
  }).catch(() =>
    call("", "POST", "/auth/sign-up/email", { email, password, name }),
  );
  return { cookie: signedIn.cookie, id: signedIn.body.user.id };
}
const sql = (text) =>
  execFileSync(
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
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: text, encoding: "utf8" },
  );
const ada = await user("Ada"),
  bob = await user("Bob");
const { body: workspace } = await call(
  ada.cookie,
  "POST",
  "/auth/organization/create",
  { name: "Pilot", slug: `pilot-${Date.now().toString(36)}` },
);
await call(ada.cookie, "POST", "/auth/organization/set-active", {
  organizationId: workspace.id,
});
const projects = [];
for (const [name, slug] of [
  ["Apollo", "APO"],
  ["Borealis", "BOR"],
  ["Cobalt", "COB"],
])
  projects.push(
    (
      await call(ada.cookie, "POST", "/project", {
        name,
        slug,
        icon: "Layout",
        workspaceId: workspace.id,
      })
    ).body,
  );
sql(`INSERT INTO workspace_member (id, workspace_id, user_id, role, joined_at)
  VALUES ('bob-${workspace.id}', '${workspace.id}', '${bob.id}', 'member', now());`);
await call(
  ada.cookie,
  "PUT",
  `/workspace/${workspace.id}/members/${bob.id}/project-access`,
  { projectAccess: "selected", projectIds: [projects[0].id] },
).catch((error) => console.error(String(error)));
for (const project of projects)
  sql(`INSERT INTO task (id, project_id, position, number, title, description, status, column_id, priority, assignee_id, created_at)
  SELECT 'seed-${project.slug}-${workspace.id.slice(0, 6)}-' || n, '${project.id}', n, n,
    '${project.name} task ' || n || ' ' || (ARRAY['fix','plan','review','write','measure'])[1 + n % 5],
    'What to do for item ' || n || repeat(' more context', n % 9),
    c.slug, c.id, (ARRAY['low','medium','high','urgent'])[1 + n % 4],
    CASE WHEN n % 3 = 0 THEN '${ada.id}' WHEN n % 3 = 1 THEN '${bob.id}' END, now() - n * interval '1 minute'
  FROM generate_series(1, ${tasks}) n
  JOIN LATERAL (SELECT slug, id FROM "column" WHERE project_id = '${project.id}' ORDER BY position, id OFFSET n % 4 LIMIT 1) c ON true;
  UPDATE project SET last_task_number = ${tasks} WHERE id = '${project.id}';
  INSERT INTO label (id, name, color, task_id, workspace_id, created_at)
  SELECT 'lab-' || id, 'area-' || number % 7, '#6366f1', id, '${workspace.id}', now() FROM task WHERE project_id = '${project.id}' AND number % 2 = 0;`);
const out = {
  organization: workspace.id,
  projects: projects.map(({ id, name }) => ({ id, name })),
};
mkdirSync(new URL("./out/", import.meta.url), { recursive: true });
writeFileSync(
  new URL("./out/pilot.json", import.meta.url),
  JSON.stringify(out, null, 2),
);
console.log(out);
