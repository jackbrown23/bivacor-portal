import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import download from "./api/download";

const room = "11111111-1111-4111-8111-111111111111";
const id = "22222222-2222-4222-8222-222222222222";
const body = { id, room, download: false };
const path = room + "/" + id + ".pdf";
const env = {
  VITE_SUPABASE_URL: "https://test.invalid",
  VITE_SUPABASE_PUBLISHABLE_KEY: "public-fixture",
  SUPABASE_SECRET_KEY: "signer-fixture",
};

const originals = new Map(
  Object.keys(env).map((key) => [key, process.env[key]]),
);
const calls: Request[] = [];
let validSession: boolean;
let material: { file: string; filename: string } | null;
let restore: () => void;

beforeEach(() => {
  Object.assign(process.env, env);
  calls.length = 0;
  validSession = true;
  material = { file: path, filename: "Demo.pdf" };
  const mock = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        calls.push(req);
        const endpoint = new URL(req.url).pathname;
        if (endpoint === "/auth/v1/user")
          return validSession
            ? Response.json({ id })
            : Response.json({ message: "expired" }, { status: 401 });
        if (endpoint === "/rest/v1/items")
          return Response.json(material ? [{ data: material }] : []);
        if (endpoint.startsWith("/storage/v1/object/sign/"))
          return Response.json({
            signedURL: "/object/sign/files/" + path + "?token=short",
          });
        return Response.json({ error: "unexpected route" }, { status: 400 });
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );
  restore = () => mock.mockRestore();
});

afterEach(() => {
  restore();
  for (const [k, v] of originals)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});

async function request(
  payload: unknown = body,
  authorization = "Bearer viewer",
  method = "POST",
) {
  let status = 0;
  let result = { url: "", error: "" };
  const headers = new Headers();
  await download(
    { headers: { authorization }, method, body: payload },
    {
      setHeader: (k, v) => headers.set(k, v),
      status(code) {
        status = code;
        return this;
      },
      json(value) {
        result = { ...result, ...value };
      },
    },
  );
  expect(headers.get("Cache-Control")).toContain("no-store");
  expect(JSON.stringify(result)).not.toContain(env.SUPABASE_SECRET_KEY);
  return { status, ...result };
}

test("reads visibility using viewer credentials, signs the stored path for 60 seconds", async () => {
  const result = await request({ ...body, file: "ignored" });
  expect(result.status).toBe(200);
  expect(new URL(result.url).searchParams.has("download")).toBeFalse();
  expect(calls).toHaveLength(3);
  const [user, items, storage] = calls;
  for (const req of [user, items]) {
    expect(req.headers.get("authorization")).toBe("Bearer viewer");
    expect(req.headers.get("apikey")).toBe(env.VITE_SUPABASE_PUBLISHABLE_KEY);
  }
  expect(Object.fromEntries(new URL(items.url).searchParams)).toMatchObject({
    id: "eq." + id,
    room_id: "eq." + room,
    kind: "eq.material",
    archived: "eq.false",
  });
  expect(storage.headers.get("apikey")).toBe(env.SUPABASE_SECRET_KEY);
  expect(new URL(storage.url).pathname).toBe(
    "/storage/v1/object/sign/files/" + path,
  );
  expect(await storage.json()).toEqual({ expiresIn: 60 });
});

test("forces attachments except for PDF previews", async () => {
  expect(
    new URL((await request({ ...body, download: true })).url).searchParams.get(
      "download",
    ),
  ).toBe("Demo.pdf");
  material = { file: room + "/" + id + ".docx", filename: "Demo.docx" };
  expect(new URL((await request()).url).searchParams.get("download")).toBe(
    "Demo.docx",
  );
});

test("denies malformed and unauthenticated requests before signing", async () => {
  expect((await request(body, "Bearer viewer", "GET")).status).toBe(405);
  expect((await request(body, "")).status).toBe(401);
  expect((await request({ ...body, id: "../" })).status).toBe(400);
  expect(calls).toHaveLength(0);
  validSession = false;
  expect((await request()).status).toBe(401);
  expect(calls).toHaveLength(1);
});

test("no signature for an item hidden by RLS or a cross-room or malformed path", async () => {
  material = null;
  expect((await request()).status).toBe(404);
  for (const file of [
    id + "/" + id + ".pdf",
    path + "/../x",
    path + "?download",
    path + ".html",
    room + "/" + id,
    room + "/" + id + ".",
    path + "\n",
  ]) {
    material = { file, filename: "Demo.pdf" };
    expect((await request()).status).toBe(404);
  }
  expect(
    calls.some((req) => req.headers.get("apikey") === env.SUPABASE_SECRET_KEY),
  ).toBeFalse();
});
