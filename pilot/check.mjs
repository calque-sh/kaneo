// Drives Kaneo's board in Chrome. PLAYWRIGHT names the package to import.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT);
export const { organization, projects } = JSON.parse(
  readFileSync(new URL("./out/pilot.json", import.meta.url)),
);
export const out = new URL("./out/", import.meta.url).pathname;
export const web = "http://localhost:5173";
export const sql = (text) =>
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
    ],
    { input: text, encoding: "utf8" },
  ).trim();
export const browser = () =>
  chromium.launch({ channel: "chrome", headless: true });
export async function signIn(chrome, name) {
  const context = await chrome.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const headers = { origin: web };
  const response = await context.request.post(
    "http://localhost:1337/api/auth/sign-in/email",
    {
      headers,
      data: { email: `${name}@example.test`, password: "pilot-pass-1" },
    },
  );
  if (!response.ok()) throw new Error(`sign in ${name}: ${response.status()}`);
  await context.request.post(
    "http://localhost:1337/api/auth/organization/set-active",
    { headers, data: { organizationId: organization } },
  );
  const page = await context.newPage();
  page.on("pageerror", (error) =>
    console.log(name, "pageerror", String(error).slice(0, 300)),
  );
  page.on("console", (message) => {
    if (message.type() === "error")
      console.log(name, "console", message.text().slice(0, 250));
  });
  return page;
}
// The dev server compiles each page the first time it is opened.
const firstCompile = 60000;
/** Opens a project's board as a person does, from the sidebar. */
export async function openBoard(page, name) {
  await page.goto(web);
  await page
    .locator('[data-sidebar="sidebar"]')
    .getByText(name, { exact: true })
    .first()
    .click({ timeout: firstCompile });
  await page.waitForURL(/\/board/, { timeout: firstCompile });
  // The home page names tasks too, and stays up until the board has loaded.
  await page
    .locator("[data-task-id]")
    .getByText(new RegExp(`${name} task \\d+`))
    .first()
    .waitFor({ timeout: firstCompile });
}
