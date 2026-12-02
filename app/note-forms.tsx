import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FolderInput, RotateCcw, Trash2, X } from "lucide-react";
import { call, folderLabel, formatDay, message, titleFor, type Folder, type Note } from "./data";
import { draftKey, readDraft, writeDraft, type Capture, type Draft } from "./drafts";
import { FolderOptions } from "./folders";
import { RichEditor } from "./rich-editor";

function sameDraft(a: Draft, b: Draft) {
  return a.body === b.body && a.day === b.day && (a.title ?? "") === (b.title ?? "")
    && (a.folderId ?? null) === (b.folderId ?? null)
    && JSON.stringify(a.document ?? null) === JSON.stringify(b.document ?? null);
}

function saveNote(client: SupabaseClient, space: string, id: string, draft: Draft) {
  return call<Note | null>(client, "save_notebook_note", {
    p_space: space, p_id: id, p_folder: draft.folderId ?? null, p_title: draft.title ?? "",
    p_body: draft.body, p_document: draft.document ?? null, p_day: draft.day, p_version: draft.version ?? null,
  });
}

function noteDraft(note: Note): Draft {
  return {
    body: note.body, day: note.activity_date, version: note.version, title: note.title,
    folderId: note.folder_id, document: note.document,
  };
}

function NoteContent({ draft, folders, disabled, trashed, onChange }: {
  draft: Draft;
  folders: Folder[];
  disabled: boolean;
  trashed?: boolean;
  onChange: (draft: Draft) => void;
}) {
  const [choosingFolder, setChoosingFolder] = useState(false);

  return (
    <>
      <div className="note-heading">
        {trashed ? (
          <h1 className="read-title">{titleFor(draft.title ?? "", draft.body)}</h1>
        ) : (
          <>
            <label htmlFor="note-title" className="sr-only">Titre de la note</label>
            <input id="note-title" className="title-input" maxLength={200} value={draft.title ?? ""} disabled={disabled}
              placeholder={draft.body.trim() ? titleFor("", draft.body) : "Titre de la note"}
              onChange={(event) => onChange({ ...draft, title: event.target.value })} />
          </>
        )}
        <div className="note-meta">
          <time dateTime={draft.day}>{formatDay(draft.day)}</time>
          <span className="meta-dot" aria-hidden>·</span>
          <span>{folderLabel(folders, draft.folderId ?? null)}</span>
          {!trashed && (
            <button type="button" className="quiet subtle-action" aria-expanded={choosingFolder}
              disabled={disabled} onClick={() => setChoosingFolder(!choosingFolder)}>
              <FolderInput size={16} aria-hidden /> Déplacer vers…
            </button>
          )}
        </div>
        {choosingFolder && !trashed && (
          <div className="folder-picker">
            <label htmlFor="note-folder">Dossier de la note</label>
            <select id="note-folder" value={draft.folderId ?? ""} disabled={disabled}
              onChange={(event) => onChange({ ...draft, folderId: event.target.value || null })}>
              <FolderOptions folders={folders} />
            </select>
          </div>
        )}
      </div>
      <RichEditor document={draft.document} body={draft.body} disabled={disabled} readOnly={trashed}
        onChange={(body, document) => onChange({ ...draft, body, document })} />
    </>
  );
}

export function CaptureNote({ client, owner, space, folderId, folders, day, onClose, onSave }: {
  client: SupabaseClient;
  owner: string;
  space: string;
  folderId: string | null;
  folders: Folder[];
  day: string;
  onClose: () => void;
  onSave: (note: Note, open: boolean) => void;
}) {
  const key = draftKey(owner, space, folderId ? "capture:" + folderId : "capture");
  const empty: Capture = { draft: { body: "", day, folderId } };
  const [capture, setCapture] = useState(() => readDraft(key, empty));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [canPersist, setCanPersist] = useState(true);
  const current = useRef(capture);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function store(value: Capture) {
    current.current = value;
    setCapture(value);
    const keep = value.pending || !sameDraft(value.draft, empty.draft);
    setCanPersist(writeDraft(key, keep ? value : undefined));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;

    const before = current.current;
    const pending = before.pending ?? { draft: before.draft, id: crypto.randomUUID() };
    if (!pending.draft.body.trim()) return;
    store({ ...before, pending });
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const note = await saveNote(client, space, pending.id, pending.draft);
      if (!note) throw new Error("Missing note");
      const latest = current.current;
      const persisted = readDraft<Capture | null>(key, null);
      const submitted = sameDraft(latest.draft, pending.draft);
      const next = submitted ? empty : { draft: latest.draft };
      current.current = next;
      setCapture(next);
      if (persisted?.pending?.id === pending.id) {
        const unchanged = sameDraft(persisted.draft, pending.draft);
        setCanPersist(writeDraft(key, unchanged ? undefined : { draft: persisted.draft }));
      }
      setStatus("Note enregistrée.");
      if (mounted.current) onSave(note, submitted);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="note-editor" aria-label="Nouvelle note" onSubmit={submit}>
      <div className="editor-actions">
        <button className="primary" type="submit" disabled={busy || (!capture.pending && !capture.draft.body.trim())}>
          {busy ? "Enregistrement…" : capture.pending ? "Réessayer l’enregistrement" : "Enregistrer"}
        </button>
        <button className="icon-btn quiet" type="button" aria-label="Fermer la note" title="Fermer la note" onClick={onClose}>
          <X size={19} aria-hidden />
        </button>
      </div>
      {capture.pending && !busy && <p className="editor-feedback muted">Réessaie le dernier enregistrement. Le texte ajouté depuis reste dans le brouillon.</p>}
      {!canPersist && <p className="editor-feedback error" role="status">Le navigateur n’a pas pu garder ce brouillon.</p>}
      {error && <p className="editor-feedback error" role="alert">{error}</p>}
      {status && <p className="editor-feedback muted" role="status">{status}</p>}
      <NoteContent draft={capture.draft} folders={folders} disabled={false}
        onChange={(draft) => store({ ...current.current, draft })} />
    </form>
  );
}

export function EditNote({ client, owner, space, folders, noteId, onClose, onChange }: {
  client: SupabaseClient;
  owner: string;
  space: string;
  folders: Folder[];
  noteId: string;
  onClose: () => void;
  onChange: () => void;
}) {
  const [note, setNote] = useState<Note | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    call<Note | null>(client, "notebook_note", { p_space: space, p_id: noteId }).then((saved) => {
      if (current) setNote(saved);
    }).catch((failure) => {
      if (current) setError(message(failure));
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [client, space, noteId, attempt]);

  if (loading) return <p className="pane-hint" role="status">Ouverture de la note…</p>;
  if (error || !note) {
    return (
      <div className="pane-hint">
        <p role="alert">{error || "Cette note est introuvable dans cet espace."}</p>
        <div className="form-actions">
          {error && <button type="button" onClick={() => setAttempt((value) => value + 1)}>Réessayer</button>}
          <button type="button" onClick={onClose}>Fermer la note</button>
        </div>
      </div>
    );
  }
  return <SavedNote client={client} storageKey={draftKey(owner, space, noteId)} space={space}
    initial={note} folders={folders} onClose={onClose} onChange={onChange} />;
}

function SavedNote({ client, storageKey, space, folders, initial, onClose, onChange }: {
  client: SupabaseClient;
  storageKey: string;
  space: string;
  folders: Folder[];
  initial: Note;
  onClose: () => void;
  onChange: () => void;
}) {
  const [note, setNote] = useState(initial);
  const [draft, setDraft] = useState(() => ({
    ...noteDraft(initial), ...readDraft<Partial<Draft>>(storageKey, {}),
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [canPersist, setCanPersist] = useState(true);
  const [refreshNeeded, setRefreshNeeded] = useState(false);
  const stale = draft.version !== note.version;
  const dirty = !sameDraft(draft, noteDraft(note));

  function store(draft: Draft) {
    setDraft(draft);
    setStatus("");
    setCanPersist(writeDraft(storageKey, draft));
  }

  async function refreshFromServer() {
    const latest = await call<Note | null>(client, "notebook_note", { p_space: space, p_id: note.id });
    if (!latest) throw new Error("Missing note");
    setNote(latest);
    setRefreshNeeded(false);
    onChange();
  }

  async function change(action: "edit" | "trash" | "restore") {
    if (busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const saved = action === "edit" ? await saveNote(client, space, note.id, draft)
        : await call<Note | null>(client, "change_note", {
          p_space: space, p_id: note.id, p_version: note.version, p_action: action,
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
        const persisted = readDraft<Draft | null>(storageKey, null);
        if (!persisted || (persisted.version === draft.version && sameDraft(persisted, draft))) {
          setCanPersist(writeDraft(storageKey));
        }
      }
      setStatus({ edit: "Note enregistrée.", trash: "Note mise à la corbeille.", restore: "Note restaurée." }[action]);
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
    <form className="note-editor" aria-label={note.trashed_at ? "Note dans la corbeille" : "Modifier la note"}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && !stale && !refreshNeeded && dirty && !note.trashed_at && draft.body.trim()) void change("edit");
      }}>
      <div className="editor-actions">
        {refreshNeeded ? (
          <button type="button" onClick={refreshLatest} disabled={busy}>Charger la dernière version</button>
        ) : note.trashed_at ? (
          <button className="primary" type="button" onClick={() => change("restore")} disabled={busy}>
            <RotateCcw size={16} aria-hidden /> Restaurer
          </button>
        ) : (
          <>
            <button className="primary" type="submit" disabled={busy || stale || !dirty || !draft.body.trim()}>Enregistrer</button>
            <button className="icon-btn quiet" type="button" onClick={() => change("trash")} disabled={busy || stale}
              aria-label="Mettre à la corbeille" title="Mettre à la corbeille"><Trash2 size={18} aria-hidden /></button>
          </>
        )}
        <button className="icon-btn quiet" type="button" onClick={onClose} disabled={busy}
          aria-label="Fermer la note" title="Fermer la note"><X size={19} aria-hidden /></button>
      </div>
      {busy || status ? <p className="editor-feedback muted" role="status">{busy ? "Enregistrement…" : status}</p> : null}
      {!canPersist && <p className="editor-feedback error" role="status">Le navigateur n’a pas pu garder ce brouillon.</p>}
      {error && <p className="editor-feedback error" role="alert">{error}</p>}
      {stale && !note.trashed_at && (
        <div className="conflict">
          <p role="status">La note a été modifiée ailleurs. Vérifie la dernière version avant d’enregistrer ton brouillon.</p>
          <strong>{titleFor(note.title, note.body)}</strong>
          <p className="muted">{folderLabel(folders, note.folder_id)} · {formatDay(note.activity_date)}</p>
          <p className="saved-body">{note.body}</p>
          <div className="form-actions">
            <button type="button" disabled={busy} onClick={() => store({ ...draft, version: note.version })}>Garder mon brouillon</button>
            <button type="button" disabled={busy} onClick={() => {
              setDraft(noteDraft(note));
              setCanPersist(writeDraft(storageKey));
            }}>Utiliser la version enregistrée</button>
          </div>
        </div>
      )}
      <NoteContent draft={note.trashed_at ? noteDraft(note) : draft} folders={folders} disabled={busy}
        trashed={Boolean(note.trashed_at)} onChange={store} />
    </form>
  );
}
