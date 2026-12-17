import { useState } from "react";
import {
  Waves,
  LayoutDashboard,
  ListChecks,
  LibraryBig,
  ClipboardList,
  Video,
  Settings2,
  LogOut,
  Eye,
  ArrowRight,
  Plus,
  FileText,
  Link2,
  Play,
  Pencil,
  Download,
  ArrowUpRight,
  Search,
  CheckCircle2,
  Circle,
  LockKeyhole,
  Archive,
} from "lucide-react";
import { db, saveItem, openFile, type Snapshot } from "./data";
import { loom, safeUrl, type Room, type Item, type Kind } from "./types";
import Settings from "./Settings";
import Editor from "./Editor";

const navigation = {
  home: ["Overview", LayoutDashboard],
  task: ["Action plan", ListChecks],
  material: ["Materials", LibraryBig],
  requirement: ["Requirements", ClipboardList],
  meeting: ["Meetings", Video],
  archive: ["Archive", Archive],
  settings: ["Room settings", Settings2],
} as const;
type Page = keyof typeof navigation;
const kinds: Kind[] = ["material", "task", "requirement", "meeting"];
const format = (date?: string) =>
  date
    ? new Date(date + "T00:00:00").toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
const byDate = (a: Item, b: Item) =>
  (a.data.date || "9999").localeCompare(b.data.date || "9999");
const type = (i: Item) =>
  loom(i.data.url)
    ? "Loom"
    : i.data.file?.split(".").pop()?.toUpperCase() || "Link";
const icon = (i: Item) =>
  loom(i.data.url) ? Play : i.data.file ? FileText : Link2;
type Props = Snapshot & {
  rooms: Room[];
  select: (s: string) => void;
  refresh: () => void;
  logout: () => void;
};
export default function Workspace(props: Props) {
  const { me, room, rooms, select, logout, refresh } = props;
  const [page, go] = useState<Page>("home"),
    [preview, show] = useState(false),
    [editing, edit] = useState<Item>();
  const [query, search] = useState(""),
    [topic, filter] = useState(""),
    [formatFilter, choose] = useState(""),
    [focus, focusOn] = useState("");
  const [err, error] = useState(""),
    [busy, wait] = useState(false);
  const owner = me.role === "owner",
    admin = owner && !preview;
  const items = props.items.filter(
    (i) => !i.archived && (admin || i.published),
  );
  const materials = items.filter((i) => i.kind === "material");
  const tasks = items.filter((i) => i.kind === "task").sort(byDate);
  const done = tasks.filter((i) => i.done).length;
  const next = tasks.filter((i) => !i.done).slice(0, 3);
  const home = page === "home";
  function visit(p: Page, id = "") {
    go(p);
    focusOn(id);
    search("");
    filter("");
    choose("");
    error("");
    window.scrollTo(0, 0);
  }
  function add(kind: Kind) {
    edit({
      id: crypto.randomUUID(),
      room_id: room.id,
      kind,
      title: "",
      data: {},
      published: false,
      archived: false,
      done: false,
      updated_at: "",
    });
  }
  async function run(action: () => Promise<void>) {
    wait(true);
    error("");
    try {
      await action();
    } catch {
      error("Could not complete that action. Refresh and check your access.");
    } finally {
      wait(false);
    }
  }
  function controls(i: Item) {
    return (
      admin && (
        <div className="controls">
          {!i.archived && <small>{i.published ? "Shared" : "Draft"}</small>}
          <button aria-label={"Edit " + i.title} onClick={() => edit(i)}>
            <Pencil size={15} />
          </button>
        </div>
      )
    );
  }
  function resource(i: Item) {
    const link = safeUrl(i.data.url),
      video = loom(link);
    return (
      <>
        {video && (
          <details>
            <summary>Watch Loom</summary>
            <Player src={video} title={i.title} />
          </details>
        )}
        {(link || i.data.file) && (
          <div className="actions">
            {link && (
              <a href={link} target="_blank" rel="noopener noreferrer">
                {video
                  ? "Open Loom"
                  : i.kind === "meeting"
                    ? "Open recording"
                    : "Open " + new URL(link).hostname}
                <ArrowUpRight />
              </a>
            )}
            {type(i) === "PDF" && (
              <button
                disabled={busy}
                onClick={() => run(() => openFile(i, false))}
              >
                View PDF
              </button>
            )}
            {i.data.file && (
              <button
                disabled={busy}
                onClick={() => run(() => openFile(i, true))}
              >
                <Download /> {i.data.filename || "Download"}
              </button>
            )}
          </div>
        )}
        {link && <small>Access is also controlled by the external host.</small>}
      </>
    );
  }
  function entry(i: Item) {
    const d = i.data,
      Icon = icon(i);
    if (i.kind === "task") {
      const Mark = i.done ? CheckCircle2 : Circle;
      return (
        <article className="task row" key={i.id}>
          {me.role === "contributor" ? (
            <button
              className="bare"
              aria-label={(i.done ? "Reopen " : "Complete ") + i.title}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await db
                    .rpc("set_done", { item_id: i.id, value: !i.done })
                    .throwOnError();
                  refresh();
                })
              }
            >
              <Mark />
            </button>
          ) : (
            <Mark aria-label={i.done ? "Complete" : "Open"} />
          )}
          <div className="grow">
            {d.milestone && <small>{d.milestone}</small>}
            <h3 className={i.done ? "done" : ""}>{i.title}</h3>
            {d.next && <p>{d.next}</p>}
            <small>
              {[
                d.owner,
                d.date ? "Due " + format(d.date) : "",
                i.done ? "Completed" : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </div>
          {controls(i)}
        </article>
      );
    }
    const related = materials.filter((m) => d.materials?.includes(m.id));
    return (
      <section key={i.id} className="entry">
        <div className="row">
          {i.kind === "material" && (
            <span className={"tile " + type(i)}>
              <Icon />
            </span>
          )}
          <div className="grow">
            {i.kind === "material" && (
              <small>{[d.topic, type(i)].filter(Boolean).join(" · ")}</small>
            )}
            {i.kind === "meeting" && <small>{format(d.date)}</small>}
            <h3>{i.title}</h3>
          </div>
          {controls(i)}
        </div>
        {i.kind === "requirement" && (
          <>
            <div className="actions">
              <span className="pill">{d.category || "To confirm"}</span>
              <span className="pill neutral">
                {d.stage || "Not demonstrated"}
              </span>
            </div>
            <p>{d.answer}</p>
            {d.owner && <p>Owner · {d.owner}</p>}
            {d.next && <p>Next · {d.next}</p>}
          </>
        )}
        {d.notes && <p>{d.notes}</p>}
        {resource(i)}
        {!!related.length && (
          <div className="actions">
            {related.map((m) => (
              <button key={m.id} onClick={() => visit("material", m.id)}>
                <Link2 />
                {m.title}
              </button>
            ))}
          </div>
        )}
      </section>
    );
  }
  const entries =
    page === "archive"
      ? props.items.filter((i) => i.archived)
      : items.filter(
          (i) =>
            i.kind === page &&
            (!focus || i.id === focus) &&
            (!topic || i.data.topic === topic) &&
            (!formatFilter || type(i) === formatFilter) &&
            [i.title, ...Object.values(i.data)]
              .join(" ")
              .toLowerCase()
              .includes(query.trim().toLowerCase()),
        );
  if (page === "task") entries.sort(byDate);
  if (page === "meeting")
    entries.sort((a, b) =>
      (b.data.date || "").localeCompare(a.data.date || ""),
    );
  const progress = (
    <div className="progress">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="44" />
        <circle
          cx="50"
          cy="50"
          r="44"
          pathLength="100"
          strokeDasharray={(100 * done) / (tasks.length || 1) + " 100"}
        />
      </svg>
      <strong>
        {done} / {tasks.length}
      </strong>
      <span>Tasks done</span>
    </div>
  );
  return (
    <div className="shell">
      <aside>
        <strong className="brand">
          <Waves size={26} /> Seal
        </strong>
        <div className="identity">
          <small>Evaluation room</small>
          {rooms.length > 1 ? (
            <select
              aria-label="Room"
              value={room.id}
              onChange={(e) => select(e.target.value)}
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id === room.id ? room.title : r.title}
                </option>
              ))}
            </select>
          ) : (
            <strong>{room.title}</strong>
          )}
        </div>
        <nav>
          {(Object.keys(navigation) as Page[]).map((p) => {
            if (!admin && (p === "archive" || p === "settings")) return null;
            const [name, Icon] = navigation[p];
            return (
              <button
                key={p}
                aria-current={page === p ? "page" : undefined}
                onClick={() => visit(p)}
              >
                <Icon />
                {name}
              </button>
            );
          })}
        </nav>
        <footer>
          <small>{me.email}</small>
          <button className="bare" onClick={logout}>
            <LogOut /> Sign out
          </button>
        </footer>
      </aside>
      <main className="content">
        <header>
          <h1>{navigation[page][0]}</h1>
          <div className="actions">
            {owner ? (
              <button
                onClick={() => {
                  show(!preview);
                  visit("home");
                }}
              >
                <Eye />
                {preview ? "Exit preview" : "Preview as buyer"}
              </button>
            ) : (
              <small>
                <LockKeyhole /> Private room
              </small>
            )}
            {admin && (home || kinds.includes(page as Kind)) && (
              <button
                className="primary"
                onClick={() => add(home ? "material" : (page as Kind))}
              >
                <Plus />
                Add {home ? "material" : page}
              </button>
            )}
          </div>
        </header>
        {err && <p role="alert">{err}</p>}
        {preview && (
          <p role="status">Buyer preview · Only shared items are visible</p>
        )}
        {home ? (
          <>
            <div className="hero">
              <div>
                <small>Welcome to your evaluation</small>
                <h2>{room.title}</h2>
                <p>
                  {room.welcome ||
                    "Follow the plan, review materials and revisit the questions raised along the way."}
                </p>
              </div>
              {progress}
            </div>
            <div className="columns">
              <section>
                <div className="row">
                  <h2 className="grow">Next steps</h2>
                  <button className="bare" onClick={() => visit("task")}>
                    Action plan <ArrowRight />
                  </button>
                </div>
                {next.length ? (
                  next.map(entry)
                ) : (
                  <p>
                    {tasks.length
                      ? "All tasks completed."
                      : "No upcoming tasks."}
                  </p>
                )}
                {admin && (
                  <button className="bare add" onClick={() => add("task")}>
                    <Plus />
                    Add task
                  </button>
                )}
              </section>
              <section>
                <div className="row">
                  <h2 className="grow">Recent materials</h2>
                  <button className="bare" onClick={() => visit("material")}>
                    View all <ArrowRight />
                  </button>
                </div>
                {materials.slice(0, 4).map((m) => {
                  const Icon = icon(m);
                  return (
                    <button
                      key={m.id}
                      className="recent row"
                      onClick={() => visit("material", m.id)}
                    >
                      <span className={"tile " + type(m)}>
                        <Icon />
                      </span>
                      <span className="grow">
                        {m.title}
                        <small>
                          {[
                            type(m),
                            m.data.topic,
                            admin && !m.published ? "Draft" : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </span>
                      <ArrowRight />
                    </button>
                  );
                })}
                {!materials.length && (
                  <p>Files, Looms and links will appear here.</p>
                )}
              </section>
            </div>
            <div className="columns">
              {(["requirement", "meeting"] as const).map((k) => {
                const [name, Icon] = navigation[k];
                return (
                  <button className="shortcut" key={k} onClick={() => visit(k)}>
                    <Icon />
                    <span className="grow">
                      {name}
                      <small>
                        {k === "meeting"
                          ? "Notes, recordings and follow-up"
                          : "Questions, answers and evidence"}
                      </small>
                    </span>
                    <ArrowRight />
                  </button>
                );
              })}
            </div>
          </>
        ) : page === "settings" ? (
          <Settings {...props} />
        ) : (
          <>
            {page !== "archive" && (
              <div className="tools">
                {focus ? (
                  <button onClick={() => visit(page)}>All materials</button>
                ) : (
                  <>
                    <label className="search">
                      <Search />
                      <input
                        aria-label="Search"
                        placeholder={
                          "Search " + navigation[page][0].toLowerCase()
                        }
                        value={query}
                        onChange={(e) => search(e.target.value)}
                      />
                    </label>
                    {page === "material" && (
                      <>
                        <select
                          aria-label="Topic"
                          value={topic}
                          onChange={(e) => filter(e.target.value)}
                        >
                          <option value="">All topics</option>
                          {Array.from(
                            new Set(materials.map((m) => m.data.topic)),
                          )
                            .filter(Boolean)
                            .map((t) => (
                              <option key={t}>{t}</option>
                            ))}
                        </select>
                        <select
                          aria-label="Type"
                          value={formatFilter}
                          onChange={(e) => choose(e.target.value)}
                        >
                          <option value="">All types</option>
                          {Array.from(new Set(materials.map(type))).map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                        </select>
                      </>
                    )}
                    {page === "task" && (
                      <strong>
                        {done} of {tasks.length} done
                      </strong>
                    )}
                  </>
                )}
              </div>
            )}
            {!entries.length ? (
              <section>
                {query || formatFilter || topic || focus
                  ? "No matching items."
                  : page === "archive"
                    ? "The archive is empty."
                    : admin
                      ? "Use Add to create the first item. It starts as a private draft."
                      : "Nothing has been shared here yet."}
              </section>
            ) : page === "archive" ? (
              <section>
                {entries.map((i) => (
                  <div key={i.id} className="row">
                    <div className="grow">
                      {i.title}
                      <small>{i.kind}</small>
                    </div>
                    {controls(i)}
                  </div>
                ))}
              </section>
            ) : page === "task" ? (
              <section>{entries.map(entry)}</section>
            ) : (
              <div className="stack">{entries.map(entry)}</div>
            )}
          </>
        )}
      </main>
      {admin && editing && (
        <Editor
          item={editing}
          isNew={!editing.updated_at}
          materials={materials}
          onClose={() => edit(undefined)}
          onSave={async (i, f) => {
            try {
              await saveItem(i, f);
            } catch {
              throw Error(
                "Save failed. Check your connection and file size or reopen the latest version.",
              );
            }
            edit(undefined);
            visit(i.archived ? "archive" : i.kind);
            refresh();
          }}
        />
      )}
    </div>
  );
}
function Player({ src, title }: { src: string; title: string }) {
  const [active, set] = useState(false);
  return active ? (
    <iframe
      title={title}
      src={src}
      allowFullScreen
      referrerPolicy="no-referrer"
      sandbox="allow-scripts allow-same-origin allow-presentation"
    />
  ) : (
    <button onClick={() => set(true)}>Load video from Loom</button>
  );
}
