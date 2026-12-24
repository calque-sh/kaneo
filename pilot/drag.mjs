// Drags a card between columns and records, every frame, which column shows it.
import { browser, openBoard, out, signIn } from "./check.mjs";
const chrome = await browser();
try {
  const page = await signIn(chrome, "ada");
  await openBoard(page, "Apollo");
  await page.waitForTimeout(800);
  const cards = page.locator("[data-task-id]").getByText(/^Apollo task \d+ /);
  const n = await cards.count();
  const boxes = [];
  for (let i = 0; i < Math.min(n, 40); i++)
    boxes.push({
      i,
      text: await cards.nth(i).textContent(),
      box: await cards.nth(i).boundingBox(),
    });
  const left = Math.min(...boxes.map((b) => b.box?.x ?? 1e9));
  const from = boxes.filter((b) => b.box && Math.abs(b.box.x - left) < 5)[1];
  const to = boxes.find(
    (b) =>
      b.box && b.box.x > left + 200 && b.box.x < left + 500 && b.box.y > 250,
  );
  await page.evaluate((text) => {
    const log = (window.__log = []);
    const from = performance.now();
    const tick = () => {
      const xs = [...document.querySelectorAll("*")]
        .filter((e) => e.childElementCount === 0 && e.textContent === text)
        .map((e) => Math.round(e.getBoundingClientRect().x))
        .join("+");
      if (log.at(-1)?.x !== xs)
        log.push({ at: Math.round(performance.now() - from), x: xs });
      requestAnimationFrame(tick);
    };
    tick();
  }, from.text);
  let status;
  page.on("response", (r) => {
    if (r.request().method() !== "GET" && /1337\/api\/task/.test(r.url()))
      status = `${r.request().method()} ${new URL(r.url()).pathname.slice(0, 40)} ${r.status()}`;
  });
  const c = (b) => [b.x + b.width / 2, b.y + b.height / 2];
  await page.mouse.move(...c(from.box));
  await page.mouse.down();
  await page.mouse.move(c(from.box)[0] + 15, c(from.box)[1] + 5, { steps: 3 });
  await page.mouse.move(...c(to.box), { steps: 12 });
  await page.waitForTimeout(150);
  const dropped = await page.evaluate(() => window.__log.length);
  await page.mouse.up();
  await page.waitForTimeout(3000);
  const log = await page.evaluate(() => window.__log);
  console.log({
    card: from.text,
    startX: Math.round(from.box.x),
    targetX: Math.round(to.box.x),
    write: status,
    afterDrop: log.slice(dropped - 1),
  });
  await page.screenshot({ path: `${out}drag.png` });
} finally {
  await chrome.close();
}
