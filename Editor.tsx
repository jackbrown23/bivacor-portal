import { useEffect, useRef, useState, type FormEvent } from "react";
import { Archive, Link2, Upload, X } from "lucide-react";
import {
  accept,
  categories,
  safeUrl,
  stages,
  topics,
  validFile,
  type Data,
  type Item,
} from "./types";
import "./editor.css";

type Props = {
  item: Item;
  isNew: boolean;
  materials: Item[];
  onSave: (item: Item, file?: File) => Promise<void>;
  onClose: () => void;
};

function MaterialsPicker({
  selected,
  materials,
}: {
  selected: string[];
  materials: Item[];
}) {
  return (
    <fieldset>
      <legend>Related materials</legend>
      {materials.length ? (
        <>
          <div className="ed-options">
            {materials.map((m) => (
              <label key={m.id} className="ed-check">
                <input
                  type="checkbox"
                  name="materials"
                  value={m.id}
                  defaultChecked={selected.includes(m.id)}
                />
                {m.title}
                {m.published ? "" : " (draft)"}
              </label>
            ))}
          </div>
          <small>Buyers can open only the materials you share with them.</small>
        </>
      ) : (
        <small>Add a material to the library to link it here.</small>
      )}
    </fieldset>
  );
}

export default function Editor({
  item,
  isNew,
  materials,
  onSave,
  onClose,
}: Props) {
  const { kind, data } = item;
  const dialog = useRef<HTMLDialogElement>(null);
  const [shared, setShared] = useState(
    !isNew && !item.archived && item.published,
  );
  const [upload, setUpload] = useState(kind === "material" && !data.url);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function save(next: Item, file?: File) {
    setError("");
    setSaving(true);
    try {
      await onSave(next, file);
    } catch (e) {
      setError(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Could not save. Check your connection or reopen the latest version.",
      );
      setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const values = new FormData(event.currentTarget);
    const text = (name: string) => String(values.get(name) ?? "").trim();
    const title = text("title");
    if (!title)
      return setError(
        kind === "requirement"
          ? "Enter the original question."
          : "Enter a title.",
      );

    const next: Data = {};
    let file: File | undefined;

    if (kind === "material" || kind === "meeting") {
      next.notes = text("notes");
      if (upload) {
        const picked = values.get("file");
        if (picked instanceof File && picked.name) {
          if (!validFile(picked))
            return setError("Choose a supported, non-empty file up to 50 MB.");
          file = picked;
        } else if (data.file) {
          next.file = data.file;
          next.filename = data.filename;
        } else return setError("Choose a file or switch to a link.");
      } else if (kind === "material" || text("url")) {
        next.url = safeUrl(text("url"));
        if (!next.url)
          return setError(
            "Enter an HTTPS link without credentials or a custom port.",
          );
      }
    }

    if (kind === "material") next.topic = text("topic");
    if (kind === "task" || kind === "meeting") next.date = text("date");
    if (kind === "task") next.milestone = text("milestone");
    if (kind === "task" || kind === "requirement") {
      next.owner = text("owner");
      next.next = text("next");
    }
    if (kind === "requirement") {
      next.answer = text("answer");
      next.category = text("category");
      next.stage = text("stage");
    }
    if (kind === "requirement" || kind === "meeting") {
      const unavailable =
        data.materials?.filter((id) => !materials.some((m) => m.id === id)) ??
        [];
      next.materials = [
        ...unavailable,
        ...values.getAll("materials").map(String),
      ];
    }
    void save(
      {
        ...item,
        title,
        data: next,
        published: shared,
        archived: false,
        done: kind === "task" && values.has("done"),
      },
      file,
    );
  }

  function archive() {
    if (
      window.confirm(
        "Archive this " +
          kind +
          "? It will be hidden from buyers. Any unsaved edits will be lost.",
      )
    ) {
      void save({ ...item, archived: true, published: false });
    }
  }

  const saveLabel = shared
    ? item.published
      ? "Save changes"
      : "Share with buyers"
    : item.archived
      ? "Restore draft"
      : item.published
        ? "Move to drafts"
        : "Save draft";

  return (
    <dialog
      ref={dialog}
      className="room-editor"
      aria-labelledby="editor-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
    >
      <form onSubmit={submit} aria-busy={saving}>
        <div className="ed-head">
          <h2 id="editor-heading">
            {isNew ? "Add" : item.archived ? "Restore" : "Edit"} {kind}
          </h2>
          <button
            type="button"
            aria-label="Close editor"
            disabled={saving}
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </div>
        <div className="ed-fields">
          {kind === "requirement" ? (
            <label>
              Original question
              <textarea
                required
                name="title"
                rows={2}
                defaultValue={item.title}
              />
            </label>
          ) : (
            <label>
              Title
              <input required name="title" defaultValue={item.title} />
            </label>
          )}
          {kind === "material" && (
            <>
              <label>
                Topic
                <input
                  name="topic"
                  list="room-topics"
                  defaultValue={data.topic}
                  placeholder="Choose or enter a topic"
                />
                <datalist id="room-topics">
                  {Array.from(
                    new Set([
                      ...topics,
                      ...materials.map((m) => m.data.topic).filter(Boolean),
                    ]),
                  ).map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </label>
              <div
                className="ed-switch"
                role="group"
                aria-label="Material source"
              >
                <button
                  type="button"
                  aria-pressed={upload}
                  onClick={() => setUpload(true)}
                >
                  <Upload size={15} />
                  Upload a file
                </button>
                <button
                  type="button"
                  aria-pressed={!upload}
                  onClick={() => setUpload(false)}
                >
                  <Link2 size={15} />
                  Link or Loom
                </button>
              </div>
              {upload && (
                <label>
                  {data.file ? "Replace file" : "Choose file"}
                  {data.file && (
                    <small>Leave blank to keep {data.filename}.</small>
                  )}
                  <input
                    type="file"
                    name="file"
                    required={!data.file}
                    accept={accept}
                  />
                  <small>
                    Up to 50 MB. PDF, DOCX, PPTX, XLSX, CSV, TXT, PNG, JPG, MP4
                    or WebM.
                  </small>
                </label>
              )}
            </>
          )}
          {kind === "task" && (
            <label>
              Milestone
              <input name="milestone" defaultValue={data.milestone} />
            </label>
          )}
          {kind === "meeting" && (
            <label>
              Meeting date
              <input type="date" name="date" defaultValue={data.date} />
            </label>
          )}
          {(kind === "meeting" || kind === "material") && (
            <>
              {!upload && (
                <label>
                  {kind === "meeting" ? "Recording link (optional)" : "Link"}
                  <input
                    type="url"
                    required={kind === "material"}
                    name="url"
                    defaultValue={data.url}
                    placeholder="https://"
                  />
                  <small>
                    Loom and other hosts manage their own access. Check sharing
                    permissions before publishing.
                  </small>
                </label>
              )}
              <label>
                {kind === "meeting" ? "Meeting notes" : "Description"}
                <textarea
                  rows={kind === "meeting" ? 5 : 2}
                  name="notes"
                  defaultValue={data.notes}
                />
              </label>
            </>
          )}
          {kind === "requirement" && (
            <>
              <label>
                Short answer
                <textarea name="answer" rows={3} defaultValue={data.answer} />
              </label>
              <div className="ed-pair">
                <label>
                  Category
                  <select
                    name="category"
                    defaultValue={data.category || "To confirm"}
                  >
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Evidence
                  <select
                    name="stage"
                    defaultValue={data.stage || "Not demonstrated"}
                  >
                    {stages.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              </div>
            </>
          )}
          {(kind === "requirement" || kind === "task") && (
            <>
              <div className={kind === "task" ? "ed-pair" : undefined}>
                <label>
                  Owner
                  <input name="owner" defaultValue={data.owner} />
                </label>
                {kind === "task" && (
                  <label>
                    Due date
                    <input name="date" type="date" defaultValue={data.date} />
                  </label>
                )}
              </div>
              <label>
                Next step
                <input name="next" defaultValue={data.next} />
              </label>
            </>
          )}
          {kind === "task" && (
            <label className="ed-check">
              <input type="checkbox" name="done" defaultChecked={item.done} />
              Task complete
            </label>
          )}
          {(kind === "requirement" || kind === "meeting") && (
            <MaterialsPicker
              selected={data.materials ?? []}
              materials={materials}
            />
          )}
        </div>
        <label className="ed-check ed-share">
          <input
            type="checkbox"
            checked={shared}
            onChange={(e) => setShared(e.target.checked)}
          />
          <span>
            Visible to buyers
            <small>
              {shared
                ? "Everyone in the room will see your changes."
                : "Only the owner will see this draft."}
            </small>
          </span>
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="ed-actions">
          {!isNew && !item.archived && (
            <button
              className="ed-archive"
              type="button"
              disabled={saving}
              onClick={archive}
            >
              <Archive size={16} />
              Archive
            </button>
          )}
          <button type="button" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button className="ed-save" type="submit" disabled={saving}>
            {saving ? "Saving…" : saveLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
