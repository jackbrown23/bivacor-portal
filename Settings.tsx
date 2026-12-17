import { useState } from "react";
import { db, type Snapshot } from "./data";

export default function Settings({
  room,
  members,
  refresh,
}: Snapshot & { refresh: () => void }) {
  const [status, set] = useState(""),
    [busy, wait] = useState(false);
  async function save(op: PromiseLike<unknown>, message: string) {
    wait(true);
    set("");
    try {
      await op;
      refresh();
      set(message);
    } catch {
      set("Could not save. Check the email, existing access and connection.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="stack">
      {status && <p role="status">{status}</p>}
      <section>
        <h2>Room details</h2>
        <form
          key={room.title + room.welcome}
          onSubmit={(e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            const title = String(fields.get("title")).trim(),
              welcome = String(fields.get("welcome")).trim();
            if (!title) return set("Enter a room name.");
            void save(
              db
                .from("rooms")
                .update({ title, welcome })
                .eq("id", room.id)
                .select("id")
                .single()
                .throwOnError(),
              "Room details saved.",
            );
          }}
        >
          <label>
            Room name
            <input
              name="title"
              defaultValue={room.title}
              required
              maxLength={100}
            />
          </label>
          <label>
            Welcome message
            <textarea
              rows={3}
              name="welcome"
              defaultValue={room.welcome}
              maxLength={800}
            />
          </label>
          <button disabled={busy}>Save for everyone</button>
        </form>
      </section>
      <section>
        <h2>Who has access</h2>
        <p>
          Viewers can open shared items. Contributors can also check off and
          reopen shared tasks. Adding access sends no email.
        </p>
        {members.map((m) => (
          <div className="row" key={m.email}>
            <span className="grow">
              {m.email}
              <small>{m.role}</small>
            </span>
            {m.role !== "owner" && (
              <button
                disabled={busy}
                onClick={() => {
                  if (confirm("Revoke access for " + m.email + "?"))
                    void save(
                      db
                        .from("members")
                        .delete()
                        .eq("room_id", room.id)
                        .eq("email", m.email)
                        .select("email")
                        .single()
                        .throwOnError(),
                      "Access revoked.",
                    );
                }}
              >
                Revoke
              </button>
            )}
          </div>
        ))}
        <form
          className="grant"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const email = String(f.get("email")).trim().toLowerCase();
            if (
              confirm(
                "Grant " +
                  email +
                  " " +
                  f.get("role") +
                  " access to all shared items?",
              )
            )
              void save(
                db
                  .from("members")
                  .insert({ email, role: f.get("role"), room_id: room.id })
                  .select("email")
                  .single()
                  .throwOnError(),
                "Access granted. No invitation sent.",
              );
          }}
        >
          <label>
            Email address
            <input name="email" required type="email" />
          </label>
          <label>
            Permission
            <select name="role">
              <option value="viewer">Viewer</option>
              <option value="contributor">Contributor</option>
            </select>
          </label>
          <button className="primary" disabled={busy}>
            Grant access
          </button>
        </form>
      </section>
    </div>
  );
}
