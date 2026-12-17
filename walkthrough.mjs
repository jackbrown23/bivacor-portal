import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
// Synthetic HTTP fixtures for the real client. No hosted services or owner login needed.
const url = "https://fictional.supabase.co";
const server = await createServer({
  server: { host: "127.0.0.1", port: 4316, strictPort: true },
  define: {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(url),
    "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": '"sb_publishable_fake"',
  },
});
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage({
    viewport: { width: 1380, height: 875 },
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("Failed to load resource"))
      errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  const room = {
    id: crypto.randomUUID(),
    title: "Northstar evaluation",
    welcome:
      "Start with the product tour, then review the open questions ahead of our next working session.",
  };
  const email = "owner@example.invalid";
  const member = { email, room_id: room.id, role: "owner" };
  const make = (kind, title, data, done = false, published = true) => ({
    kind,
    title,
    data,
    id: crypto.randomUUID(),
    room_id: room.id,
    updated_at: new Date().toISOString(),
    archived: false,
    done,
    published,
  });
  const items = [
    make("task", "Choose a pilot workflow", {
      owner: "Northstar",
      date: "2027-02-04",
      milestone: "Discovery",
    }),
    make("task", "Review the sample report", {
      owner: "Project team",
      date: "2027-02-08",
      milestone: "Technical review",
    }),
    make("task", "Agree on success criteria", {
      owner: "Both teams",
      date: "2027-02-11",
      milestone: "Pilot planning",
    }),
    make("task", "Schedule a walkthrough", {}, true),
    make("material", "Product tour", {
      topic: "Demos",
      url: "https://www.loom.com/share/" + "a".repeat(32),
    }),
    make("material", "Sample review report", {
      topic: "Documents",
      file: room.id + "/" + crypto.randomUUID() + ".pdf",
      filename: "Sample.pdf",
    }),
    make("material", "Pilot workbook", {
      topic: "Documents",
      url: "https://example.invalid/",
    }),
    make("material", "Assurance overview", {
      topic: "Assurance",
      file: room.id + "/" + crypto.randomUUID() + ".pdf",
      filename: "Overview.pdf",
    }),
    make("meeting", "Discovery session", {
      notes: "Fictional meeting",
      materials: [],
    }),
    make("requirement", "Can we export the report?", { materials: [] }),
    make("task", "Private draft", {}, false, false),
  ];
  let revoked = false;
  await page.route(url + "/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    const send = (json, status = 200) => route.fulfill({ status, json });
    if (path === "/auth/v1/otp") return send({});
    if (path === "/auth/v1/verify")
      return send({
        access_token: "test",
        refresh_token: "test",
        expires_in: 3600,
        token_type: "bearer",
        user: { id: crypto.randomUUID(), email },
      });
    if (path.endsWith("/rooms"))
      return revoked
        ? send({}, 403)
        : send(req.headers().accept.includes("object") ? room : [room]);
    if (path.endsWith("/members")) return send([member]);
    if (path.startsWith("/storage/v1/object/files/")) {
      assert(path.endsWith(".pdf"));
      return send({ Key: path });
    }
    if (path.endsWith("/items")) {
      if (req.method() === "PATCH") {
        const id = new URL(req.url()).searchParams.get("id").slice(3);
        const item = items.find((i) => i.id === id);
        Object.assign(item, req.postDataJSON());
        return send({ id });
      }
      if (req.method() === "POST") {
        const item = req.postDataJSON();
        items.unshift({ ...item, updated_at: new Date().toISOString() });
        return send({ id: item.id });
      }
      return send(items.filter((i) => member.role === "owner" || i.published));
    }
    return send({}, 403);
  });
  await page.route("**/api/download", (r) =>
    r.fulfill({ status: 403, json: {} }),
  );
  await page.goto(server.resolvedUrls.local[0]);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).click();
  const field = (name) => page.locator('[name="' + name + '"]');
  const capture = async (name) => {
    if (!process.env.CAPTURES) return;
    await mkdir(process.env.CAPTURES, { recursive: true });
    await page.screenshot({
      path: process.env.CAPTURES + "/" + name + ".png",
      fullPage: true,
    });
  };
  await page.locator("input[type=email]").fill(email);
  await click("Email me a code");
  await field("code").fill("123456");
  await click("Open room");
  await click("Preview as buyer");
  await capture("overview");
  await page.setViewportSize({ width: 390, height: 844 });
  await capture("mobile");
  for (const name of ["Action plan", "Meetings", "Requirements", "Materials"]) {
    await page.locator("nav").getByText(name).click();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      390,
    );
    assert.equal(await page.getByText("Private draft").count(), 0);
  }
  await page.getByLabel("Type", { exact: true }).selectOption("PDF");
  assert.equal(await btn("View PDF").count(), 2);
  await btn("View PDF").first().click();
  await page.getByRole("alert").waitFor();
  await capture("denied");
  await page.setViewportSize({ width: 1380, height: 875 });
  await click("Exit preview");
  await click("Add task");
  await field("title").fill("Review new task");
  await page.locator("dialog button[type=submit]").click();
  await page.getByText("Review new task", { exact: true }).waitFor();
  await click("Edit Review new task");
  await page.locator(".ed-share input").check();
  await click("Share with buyers");
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page
    .getByText("Review new task", { exact: true })
    .locator("xpath=ancestor::article")
    .getByText("Shared")
    .waitFor();
  await click("Edit Review new task");
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator(".ed-archive").click();
  await page.getByRole("heading", { name: "Archive" }).waitFor();
  await click("Edit Review new task");
  await click("Restore draft");
  await page
    .getByText("Review new task", { exact: true })
    .locator("xpath=ancestor::article")
    .getByText("Draft")
    .waitFor();
  await click("Materials");
  await click("Add material");
  await field("title").fill("Review file");
  await field("file").setInputFiles({
    name: "report.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await page.locator(".ed-share input").check();
  await click("Share with buyers");
  await page.getByText("Review file", { exact: true }).waitFor();
  await click("Requirements");
  await click("Add requirement");
  await field("title").fill("Where is the report?");
  await page.getByLabel("Review file").check();
  await page.locator(".ed-share input").check();
  await click("Share with buyers");
  await click("Review file");
  await page.getByText("report.pdf", { exact: true }).waitFor();
  await click("Room settings");
  await page.getByText("Who has access").waitFor();
  member.role = "viewer";
  await page.reload();
  await page.getByText("Private room").waitFor();
  assert.equal(await btn("Room settings").count(), 0);
  revoked = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByText("Room unavailable").waitFor();
  assert.deepEqual(errors, []);
  console.log("Browser walkthrough passed");
} finally {
  await browser.close();
  await server.close();
}
