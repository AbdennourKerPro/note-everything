import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { call, formatDay, message, type Note } from "./data";
import { draftKey, readDraft, writeDraft, type Capture, type Draft } from "./drafts";

function NoteFields({ draft, onChange, disabled }: {
  draft: Draft; onChange: (draft: Draft) => void; disabled: boolean;
}) {
  return (
    <>
      <label htmlFor="note-body">Note</label>
      <textarea id="note-body" rows={5} value={draft.body} disabled={disabled}
        placeholder="What did you do or want to remember?"
        onChange={(event) => onChange({ ...draft, body: event.target.value })} required />
      <div className="activity-date">
        <label htmlFor="note-day">Activity date</label>
        <input id="note-day" type="date" min="0001-01-01" max="9999-12-31"
          value={draft.day} disabled={disabled} required
          onChange={(event) => onChange({ ...draft, day: event.target.value })} />
      </div>
    </>
  );
}

export function CaptureNote({ client, owner, space, day, onSave }: {
  client: SupabaseClient; owner: string; space: string; day: string; onSave: () => void;
}) {
  const key = draftKey(owner, space);
  const empty = { draft: { body: "", day } };
  const [capture, setCapture] = useState<Capture>(() => readDraft(key, empty));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [canPersist, setCanPersist] = useState(true);
  const current = useRef(capture);

  function store(value: Capture) {
    current.current = value;
    setCapture(value);
    const keep = value.pending || value.draft.body || value.draft.day !== day;
    setCanPersist(writeDraft(key, keep ? value : undefined));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;

    const before = current.current;
    const pending = before.pending ?? { draft: before.draft, id: crypto.randomUUID() };
    store({ ...before, pending });
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const note = await call<Note>(client, "create_note", {
        p_space: space, p_id: pending.id, p_body: pending.draft.body, p_day: pending.draft.day,
      });
      const latest = current.current;
      const persisted = readDraft<Capture | null>(key, null);
      const localMatches = latest.draft.body === pending.draft.body && latest.draft.day === pending.draft.day;
      const next = localMatches ? empty : { draft: latest.draft };
      current.current = next;
      setCapture(next);
      if (persisted?.pending?.id === pending.id) {
        const savedMatches = persisted.draft.body === pending.draft.body && persisted.draft.day === pending.draft.day;
        setCanPersist(writeDraft(key, savedMatches ? undefined : { draft: persisted.draft }));
      }
      setStatus("Saved for " + formatDay(note.activity_date) + ".");
      onSave();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="editor" aria-label="New note" onSubmit={submit}>
      <NoteFields draft={capture.draft} disabled={false}
        onChange={(draft) => store({ ...current.current, draft })} />
      {capture.pending && !busy && <p className="muted">Retry the previous save first. Any new text stays in your draft.</p>}
      {!canPersist && <p className="error" role="status">This browser couldn’t keep a local draft.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions">
        <button className="primary" type="submit" formNoValidate={Boolean(capture.pending)}
          disabled={busy || (!capture.pending && !capture.draft.body.trim())}>
          {busy ? "Saving…" : capture.pending ? "Retry save" : "Save note"}
        </button>
        <span className="muted" role="status">{status}</span>
      </div>
    </form>
  );
}

export function EditNote({ client, owner, space, noteId, onClose, onChange }: {
  client: SupabaseClient; owner: string; space: string; noteId: string;
  onClose: () => void; onChange: () => void;
}) {
  const [note, setNote] = useState<Note | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    call<Note[]>(client, "get_note", { p_space: space, p_id: noteId }).then(([saved]) => {
      if (current) setNote(saved ?? null);
    }).catch((failure) => {
      if (current) setError(message(failure));
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [client, space, noteId, attempt]);

  if (loading) return <p role="status">Opening note…</p>;
  if (error || !note) {
    return (
      <section className="editor">
        <p role="alert">{error || "This note is unavailable in this space."}</p>
        <div className="form-actions">
          {error && <button type="button" onClick={() => setAttempt(attempt + 1)}>Retry</button>}
          <button type="button" onClick={onClose}>Close note</button>
        </div>
      </section>
    );
  }
  return <SavedNote client={client} storageKey={draftKey(owner, space, noteId)} space={space}
    initial={note} onClose={onClose} onChange={onChange} />;
}

function SavedNote({ client, storageKey, space, initial, onClose, onChange }: {
  client: SupabaseClient; storageKey: string; space: string; initial: Note;
  onClose: () => void; onChange: () => void;
}) {
  const [note, setNote] = useState(initial);
  const [draft, setDraft] = useState(() => readDraft(storageKey, noteDraft(initial)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [canPersist, setCanPersist] = useState(true);
  const [refreshNeeded, setRefreshNeeded] = useState(false);
  const stale = draft.version !== note.version;
  const dirty = draft.body !== note.body || draft.day !== note.activity_date;

  function store(draft: Draft) {
    setDraft(draft);
    setStatus("");
    setCanPersist(writeDraft(storageKey, draft));
  }

  async function refreshFromServer() {
    const [latest] = await call<Note[]>(client, "get_note", { p_space: space, p_id: note.id });
    if (!latest) throw new Error("Missing note");
    setNote(latest);
    setRefreshNeeded(false);
    onChange();
  }

  async function change(action: "edit" | "trash" | "restore") {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const saved = await call<Note | null>(client, "change_note", {
        p_space: space, p_id: note.id, p_version: note.version, p_action: action,
        ...(action === "edit" && { p_body: draft.body, p_day: draft.day }),
      });
      if (!saved) {
        setRefreshNeeded(true);
        await refreshFromServer();
        return;
      }
      setNote(saved);
      const keepDraft = action !== "edit" && (dirty || stale);
      if (!keepDraft) {
        setDraft(noteDraft(saved));
        setCanPersist(writeDraft(storageKey));
      }
      setStatus({ edit: "Changes saved.", trash: "Moved to trash.", restore: "Note restored." }[action]);
      onChange();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  async function refreshLatest() {
    setBusy(true);
    setError("");
    try {
      await refreshFromServer();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="editor" aria-label={note.trashed_at ? "Trashed note" : "Edit note"}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && !stale && !refreshNeeded && dirty && !note.trashed_at) void change("edit");
      }}>
      {note.trashed_at ? (
        <div>
          <p className="muted">In trash · {formatDay(note.activity_date)}</p>
          <p className="saved-body">{note.body}</p>
        </div>
      ) : (
        <NoteFields draft={draft} onChange={store} disabled={busy} />
      )}
      {stale && !note.trashed_at && (
        <div className="conflict">
          <p role="status">The saved note changed. Review it before saving your draft.</p>
          <p className="muted">Saved for {formatDay(note.activity_date)}</p>
          <p className="saved-body">{note.body}</p>
          <div className="form-actions">
            <button type="button" disabled={busy} onClick={() => store({ ...draft, version: note.version })}>
              Keep my draft
            </button>
            <button type="button" disabled={busy} onClick={() => {
              setDraft(noteDraft(note));
              setCanPersist(writeDraft(storageKey));
            }}>Use saved note</button>
          </div>
        </div>
      )}
      {!canPersist && <p className="error" role="status">This browser couldn’t keep a local draft.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions">
        {refreshNeeded ? (
          <button type="button" onClick={refreshLatest} disabled={busy}>Load latest note</button>
        ) : note.trashed_at ? (
          <button className="primary" type="button" onClick={() => change("restore")} disabled={busy}>Restore note</button>
        ) : (
          <>
            <button className="primary" type="submit" disabled={busy || stale || !dirty || !draft.body.trim()}>
              Save changes
            </button>
            <button className="quiet" type="button" onClick={() => change("trash")} disabled={busy || stale}>
              Move to trash
            </button>
          </>
        )}
        <button className="quiet" type="button" onClick={onClose} disabled={busy}>Close note</button>
        <span className="muted" role="status">{busy ? "Saving…" : status}</span>
      </div>
    </form>
  );
}

function noteDraft(note: Note): Draft {
  return { body: note.body, day: note.activity_date, version: note.version };
}
