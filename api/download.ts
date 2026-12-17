import { createClient } from "@supabase/supabase-js";
import type { IncomingHttpHeaders } from "node:http";

type Request = {
  method?: string;
  headers: IncomingHttpHeaders;
  body?: unknown;
};
type Response = {
  setHeader(name: string, value: string): void;
  status(code: number): Response;
  json(body: { error: string } | { url: string }): void;
};

const uuidPattern = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const uuid = new RegExp("^" + uuidPattern + "$");
const fileNamePattern = new RegExp("^" + uuidPattern + "[.]([a-z0-9]{1,12})$");
const auth = {
  persistSession: false,
  autoRefreshToken: false,
  detectSessionInUrl: false,
};

export default async function download(req: Request, res: Response) {
  res.setHeader("Cache-Control", "private, no-store");
  const fail = (status: number, error: string) =>
    res.status(status).json({ error });
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return fail(405, "Use POST.");
  }
  const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
  if (!token) return fail(401, "Please sign in again.");

  const {
    VITE_SUPABASE_URL: url,
    VITE_SUPABASE_PUBLISHABLE_KEY: key,
    SUPABASE_SECRET_KEY: secret,
  } = process.env;
  if (!url || !key || !secret)
    return fail(503, "File access is not configured.");

  try {
    const { id, room, download } = (req.body ?? {}) as Record<string, unknown>;
    if (
      typeof id !== "string" ||
      !uuid.test(id) ||
      typeof room !== "string" ||
      !uuid.test(room) ||
      typeof download !== "boolean"
    )
      return fail(400, "Invalid file request.");

    // Read as the viewer. Membership, session validity and publication are checked by RLS.
    const caller = createClient(url, key, {
      auth,
      global: { headers: { Authorization: "Bearer " + token } },
    });
    const user = await caller.auth.getUser(token);
    if (user.error || !user.data.user)
      return fail(401, "Please sign in again.");
    const { data: item, error } = await caller
      .from("items")
      .select("data")
      .eq("room_id", room)
      .eq("id", id)
      .eq("kind", "material")
      .eq("archived", false)
      .maybeSingle();
    if (error) return fail(503, "Unable to verify access. Try again.");
    const { file, filename } = item?.data ?? {};
    const missing = () => fail(404, "File unavailable or access revoked.");
    if (typeof file !== "string") return missing();
    const [folder, name, ...extra] = file.split("/");
    const ext = fileNamePattern.exec(name)?.[1];
    if (folder !== room || extra.length || !ext) return missing();

    // Only the canonical stored path may cross the privilege boundary.
    const signer = createClient(url, secret, { auth });
    const attachment =
      typeof filename === "string" &&
      filename.toLowerCase().endsWith("." + ext) &&
      /^[^/\\\x00-\x1f\x7f"]{1,160}$/.test(filename)
        ? filename
        : name;
    const signed = await signer.storage
      .from("files")
      .createSignedUrl(file, 60, {
        download: download || ext !== "pdf" ? attachment : false,
      });
    if (signed.error) return fail(503, "Unable to open the file. Try again.");
    return res.status(200).json({ url: signed.data.signedUrl });
  } catch {
    return fail(503, "Unable to open the file. Try again.");
  }
}
