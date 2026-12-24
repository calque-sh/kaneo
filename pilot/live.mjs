import { browser, openBoard, out, projects, signIn, sql } from "./check.mjs";
const chrome = await browser();
try {
  await Promise.all(
    ["ada", "bob"].map(async (name) => {
      const page = await signIn(chrome, name);
      const requests = [];
      page.on("request", (r) => {
        const u = new URL(r.url());
        if (u.port !== "5173")
          requests.push(`${r.method()} ${u.port}${u.pathname}`.slice(0, 90));
      });
      await openBoard(page, "Apollo").catch((e) =>
        console.log(name, String(e).slice(0, 300)),
      );
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${out}${name}.png` });
      console.log(
        name,
        requests.filter((r) => /8797|calque|task\/tasks/.test(r)),
      );
      if (name !== "ada") return;
      const first = await page
        .locator("[data-task-id]")
        .getByText(/Apollo task \d+ \w+/)
        .first()
        .textContent();
      const number = /task (\d+)/.exec(first)[1];
      const title = `Written in psql ${Date.now()}`;
      const from = Date.now();
      sql(
        `UPDATE task SET title = '${title}' WHERE project_id = '${projects[0].id}' AND number = ${number};`,
      );
      await page
        .getByText(title)
        .first()
        .waitFor({ timeout: 10000 })
        .then(
          () =>
            console.log(
              "live change shown after",
              Date.now() - from,
              "ms, docker exec included",
            ),
          () => {
            console.log("live change NOT shown");
            process.exitCode = 1;
          },
        );
    }),
  );
} finally {
  await chrome.close();
}
