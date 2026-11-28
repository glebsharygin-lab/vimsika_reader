const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const sourcePdf = process.argv[2];
assert.ok(sourcePdf && fs.existsSync(sourcePdf), "Pass the publisher PDF path.");
const source = fs.readFileSync(sourcePdf);

async function setup(browser, configured) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const url = "https://verpoorten-test.invalid/";
  let sourceRequests = 0;
  const types = {
    ".html": "text/html", ".css": "text/css", ".js": "application/javascript",
    ".mjs": "application/javascript", ".json": "application/json",
  };

  await context.route("**/*", async (route) => {
    const request = new URL(route.request().url());
    if (request.origin !== new URL(url).origin) return route.abort();
    if (request.pathname === "/edition.pdf") {
      sourceRequests++;
      return route.fulfill({ contentType: "application/pdf", body: source });
    }
    if (request.pathname === "/auth-config.js") {
      return route.fulfill({ contentType: "application/javascript", body: "window.VIMSIKA_AUTH_CONFIG={};" });
    }
    const name = request.pathname === "/" ? "index.html" : decodeURIComponent(request.pathname.slice(1));
    const file = path.resolve(root, name);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404 });
    const body = name === "index.html" && configured
      ? fs.readFileSync(file, "utf8").replace('<html lang="en">', '<html lang="en" data-verpoorten-source="./edition.pdf">')
      : fs.readFileSync(file);
    return route.fulfill({ contentType: types[path.extname(file)] || "application/octet-stream", body });
  });

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await page.locator(".passage-card").first().waitFor();
  return { context, page, errors, sourceRequests: () => sourceRequests };
}

async function openFromToken(page) {
  await page.evaluate(() => {
    state.view = "reading";
    state.selectedSources = new Set(["san_levi_1925"]);
    state.openPassages.add("v1");
    state.openSourcePanels.add("v1:san_levi_1925");
    renderReader();
  });
  await page.locator('#v1 [data-token-source="san_levi_1925"]').filter({hasText:"cittamātraṃ"}).first().click();
  assert.ok(await page.locator(".lexical-details").isVisible());
  await page.locator(".dictionary-token button").first().click();
  return page.getByRole("dialog", { name: "Verpoorten dictionary" });
}

async function search(dialog, term, scope = "all") {
  await dialog.getByLabel("Search in").selectOption(scope);
  await dialog.getByRole("searchbox").fill(term);
  await dialog.getByRole("button", { name: "Search", exact: true }).click();
  return dialog.getByRole("article", { name: "Selected entry" });
}

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  });
  try {
    const automatic = await setup(browser, true);
    let dialog = await openFromToken(automatic.page);
    await dialog.getByRole("status").filter({ hasText: "8,708 dictionary entries" }).waitFor({ timeout: 60000 });
    let entry = dialog.getByRole("article", { name: "Selected entry" });
    assert.equal(await entry.getByRole("heading").innerText(), "CITTAMĀTRA");
    assert.match(await entry.getByRole("link").getAttribute("href"), /#page=242$/);
    assert.ok((await entry.locator(".dictionary-definition").innerText()).length > 50);
    assert.equal(automatic.sourceRequests(), 1);

    entry = await search(dialog, "विज्ञप्ति", "headword");
    assert.equal(await entry.getByRole("heading").innerText(), "VIJÑAPTI");
    assert.ok((await entry.locator(".dictionary-definition").innerText()).length > 500);
    assert.equal(await entry.getByRole("link").innerText(), "Printed p. 697");
    entry = await search(dialog, "bhāvanā", "headword");
    const body = await entry.locator(".dictionary-definition").innerText();
    assert.match(body, /Liste des traductions françaises/u);
    assert.match(body, /Liste des traductions anglaises/u);
    await search(dialog, "intuition");
    assert.ok(await dialog.locator(".dictionary-results button").count());
    entry = await search(dialog, "YUVATIPRAKHYA", "headword");
    assert.equal(await entry.getByRole("heading").innerText(), "YUVATIPRAKHYA");
    entry = await search(dialog, "", "headword");
    assert.equal(await entry.getByRole("heading").innerText(), "Ā");
    assert.match(await dialog.locator(".dictionary-pager").innerText(), /1–40 of 8,708/u);
    await dialog.getByRole("button", {name:"Next",exact:true}).click();
    assert.match(await dialog.locator(".dictionary-pager").innerText(), /41–80 of 8,708/u);
    await dialog.getByRole("button", {name:"Close dictionary",exact:true}).click();

    await automatic.page.evaluate(() => {
      state.view = "analysis";
      state.analysisQuery = "intuition";
      renderReader();
    });
    await automatic.page.locator('[data-verpoorten-open="intuition"]').click();
    assert.equal(await dialog.getByRole("searchbox").inputValue(), "intuition");
    assert.equal(await dialog.getByLabel("Search in").inputValue(), "all");
    assert.ok(await dialog.locator(".dictionary-results button").count());
    await dialog.getByRole("button", {name:"Close dictionary",exact:true}).click();

    await automatic.page.reload();
    dialog = await openFromToken(automatic.page);
    await dialog.getByRole("status").filter({ hasText: "8,708 dictionary entries" }).waitFor();
    assert.ok(await dialog.getByRole("heading", { name: "CITTAMĀTRA" }).isVisible());
    assert.equal(automatic.sourceRequests(), 1);
    assert.deepEqual(automatic.errors, []);
    await automatic.context.close();

    const manual = await setup(browser, false);
    dialog = await openFromToken(manual.page);
    const fileInput = dialog.locator("[data-dictionary-file]");
    await fileInput.setInputFiles({ name: "other.pdf", mimeType: "application/pdf", buffer: Buffer.from("other") });
    await dialog.getByRole("status").filter({hasText:"Choose the University"}).waitFor();
    await fileInput.setInputFiles(sourcePdf);
    await dialog.getByRole("status").filter({ hasText: "8,708 dictionary entries" }).waitFor({ timeout: 60000 });
    assert.equal(await dialog.getByRole("article").getByRole("heading").innerText(), "CITTAMĀTRA");
    assert.equal(manual.sourceRequests(), 0);
    assert.deepEqual(manual.errors, []);
    await manual.context.close();
    console.log("PASS: all 8,708 entries, automatic edition loading, explicit import, wrong edition rejection, IndexedDB restoration, Sanskrit and entry-text searches, browsing, and native token lookup.");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
