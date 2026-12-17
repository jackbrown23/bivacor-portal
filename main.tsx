import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { LockKeyhole, Waves } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import { db, configured, read, type Snapshot } from "./data";
import type { Room } from "./types";
import Workspace from "./Workspace";
import "./style.css";

export function Brand() {
  return (
    <strong className="brand">
      <Waves size={26} /> Seal
    </strong>
  );
}
function Gate({ children }: { children: React.ReactNode }) {
  return (
    <main className="gate">
      <section>
        <Brand />
        {children}
      </section>
    </main>
  );
}
function Login() {
  const [email, setEmail] = useState(""),
    [sent, send] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  return (
    <Gate>
      <h1>{sent ? "Check your email" : "Evaluation room"}</h1>
      <p>
        {sent
          ? "If you have access, enter the code sent to " + email + "."
          : "Use the email address your host added to the room."}
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const token = String(
            new FormData(e.currentTarget).get("code") || "",
          ).trim();
          wait(true);
          fail("");
          try {
            const { error } = sent
              ? await db.auth.verifyOtp({ email, token, type: "email" })
              : await db.auth.signInWithOtp({ email });
            if (
              error &&
              (sent || error.status === 429 || (error.status ?? 500) >= 500)
            )
              throw error;
            send(true);
          } catch {
            fail(
              sent
                ? "That code could not be verified. Check it or request another."
                : "Unable to request a code. Wait a minute and try again.",
            );
          } finally {
            wait(false);
          }
        }}
      >
        {sent ? (
          <label>
            Sign-in code
            <input
              key="code"
              name="code"
              autoComplete="one-time-code"
              inputMode="numeric"
              required
            />
          </label>
        ) : (
          <label>
            Email address
            <input
              key="email"
              required
              type="email"
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Please wait…" : sent ? "Open room" : "Email me a code"}
        </button>
        {sent && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              send(false);
              fail("");
            }}
          >
            Request another code
          </button>
        )}
      </form>
      <small>
        <LockKeyhole /> Invitation only
      </small>
    </Gate>
  );
}
async function logout() {
  const { error } = await db.auth.signOut({ scope: "local" });
  if (error) {
    sessionStorage.clear();
    location.reload();
  }
}
function Rooms({ email }: { email: string }) {
  const [rooms, list] = useState<Room[]>(),
    [selected, select] = useState(""),
    [data, set] = useState<Snapshot>(),
    [failed, fail] = useState(false);
  useEffect(() => {
    let active = true;
    db.from("rooms")
      .select("*")
      .order("title")
      .then(({ data, error }) => {
        if (!active) return;
        if (error) return fail(true);
        list(data);
        select(data[0]?.id || "");
      });
    return () => {
      active = false;
    };
  }, []);
  const [version, refresh] = useState(0);
  useEffect(() => {
    if (!selected) return;
    let active = true,
      revision = 0;
    const load = async () => {
      const n = ++revision;
      try {
        const snapshot = await read(selected, email);
        if (active && n === revision) set(snapshot);
      } catch {
        if (active && n === revision) {
          set(undefined);
          fail(true);
        }
      }
    };
    void load();
    const timer = setInterval(load, 60000);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [selected, version]);
  if (failed || rooms?.length === 0)
    return (
      <Gate>
        <h1>{failed ? "Room unavailable" : "No rooms available"}</h1>
        <p>
          Check your connection or ask your host to confirm access for {email}.
        </p>
        <button onClick={() => location.reload()}>Retry</button>{" "}
        <button onClick={logout}>Sign out</button>
      </Gate>
    );
  if (!rooms || !data || data.room.id !== selected)
    return <Gate>Opening room…</Gate>;
  return (
    <Workspace
      key={selected + data.me.role}
      {...data}
      rooms={rooms}
      select={select}
      refresh={() => refresh((v) => v + 1)}
      logout={logout}
    />
  );
}
function App() {
  const [session, set] = useState<Session | null>();
  useEffect(() => {
    if (!configured) return;
    const { data } = db.auth.onAuthStateChange((_, s) => set(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (!configured)
    return (
      <Gate>
        <h1>Room setup pending</h1>
        <p>Sign-in is unavailable until the host connects the room.</p>
      </Gate>
    );
  if (session === undefined) return <Gate>Checking access…</Gate>;
  return session?.user.email ? (
    <Rooms key={session.user.id} email={session.user.email} />
  ) : (
    <Login />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
