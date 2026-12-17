import { createClient } from "@supabase/supabase-js";
import { validFile, type Room, type Item, type Member } from "./types";
const url = String(import.meta.env.VITE_SUPABASE_URL);
const key = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
export const configured = !!(
  url?.match(/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/) &&
  key?.startsWith("sb_publishable_")
);
export const db = createClient(
  configured ? url : "https://unconfigured.invalid",
  configured ? key : "missing",
  { auth: { storage: sessionStorage, detectSessionInUrl: false } },
);
export type Snapshot = {
  room: Room;
  members: Member[];
  items: Item[];
  me: Member;
};
async function readItems(id: string) {
  const result: Item[] = [];
  for (;;) {
    const { data, count } = await db
      .from("items")
      .select("*", { count: "exact" })
      .eq("room_id", id)
      .order("updated_at", { ascending: false })
      .order("id")
      .range(result.length, result.length + 499)
      .throwOnError();
    result.push(...(data as Item[]));
    if (!data.length || count === null || result.length >= count) return result;
  }
}
export async function read(id: string, email: string): Promise<Snapshot> {
  const [{ data: room }, { data: members }, items] = await Promise.all([
    db.from("rooms").select("*").eq("id", id).single().throwOnError(),
    db
      .from("members")
      .select("*")
      .eq("room_id", id)
      .order("email")
      .throwOnError(),
    readItems(id),
  ]);
  const me = members.find((m) => m.email === email.toLowerCase());
  if (!me) throw Error("Room unavailable");
  return { room, members, items, me } as Snapshot;
}
export async function saveItem(item: Item, file?: File) {
  let data = { ...item.data };
  if (file) {
    if (!validFile(file)) throw Error("Choose a supported file up to 50 MB.");
    const path =
      item.room_id +
      "/" +
      crypto.randomUUID() +
      "." +
      file.name.split(".").pop()!.toLowerCase();
    const { error } = await db.storage
      .from("files")
      .upload(
        path,
        file.slice(
          0,
          file.size,
          path.endsWith(".pdf")
            ? "application/pdf"
            : "application/octet-stream",
        ),
        { cacheControl: "0", upsert: false },
      );
    if (error)
      throw Error(
        "Upload failed. Check the file size and your access, then try again.",
      );
    data = { ...data, file: path, filename: file.name, url: undefined };
  }
  const values = {
    title: item.title,
    data,
    done: item.done,
    published: item.published,
    archived: item.archived,
  };
  const q = db.from("items");
  const write = item.updated_at
    ? q
        .update(values)
        .eq("room_id", item.room_id)
        .eq("id", item.id)
        .eq("updated_at", item.updated_at)
    : q.insert({
        ...values,
        id: item.id,
        kind: item.kind,
        room_id: item.room_id,
      });
  await write.select("id").single().throwOnError();
}
export async function openFile(item: Item, download: boolean) {
  const {
    data: { session },
  } = await db.auth.getSession();
  if (!session) throw Error();
  const r = await fetch("/api/download", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + session.access_token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ id: item.id, room: item.room_id, download }),
  });
  if (!r.ok) throw Error();
  const { url: link } = await r.json();
  const target = new URL(link);
  if (
    target.origin !== new URL(url).origin ||
    !target.pathname.startsWith("/storage/v1/object/sign/files/")
  )
    throw Error();
  window.location.assign(target.href);
}
