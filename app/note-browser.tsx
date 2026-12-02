import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft, FileText, Search } from "lucide-react";
import { call, folderLabel, formatDay, message, type Folder, type NoteSummary } from "./data";

export type SearchCriteria = { keywords: string; from: string | null; to: string | null };

const minDate = "0001-01-01";
const maxDate = "9999-12-31";
const pageSize = 30;

export function SearchForm({ value, onSearch }: {
  value: SearchCriteria | null; onSearch: (criteria: SearchCriteria | null) => void;
}) {
  const [keywords, setKeywords] = useState(value?.keywords ?? "");
  const [mode, setMode] = useState(!value?.from && !value?.to ? "any" : value.from === value.to ? "day" : "range");
  const [from, setFrom] = useState(value?.from ?? value?.to ?? "");
  const [to, setTo] = useState(value?.to ?? "");
  const [failure, setFailure] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    setFailure("");
    if (mode === "range" && to < from) {
      setFailure("La date de fin doit être égale ou postérieure à la date de début.");
      return;
    }
    const term = keywords.trim();
    const start = mode === "any" ? null : from;
    const end = mode === "range" ? to : start;
    onSearch(term || start ? { keywords: term, from: start, to: end } : null);
  }

  return (
    <form className="search-form" aria-label="Filtres de recherche" onSubmit={submit}>
      <label htmlFor="search-terms">Mots-clés</label>
      <input id="search-terms" type="search" maxLength={250} placeholder="Titre ou contenu" value={keywords}
        onChange={(event) => setKeywords(event.target.value)} />
      <label htmlFor="search-mode">Date de la note</label>
      <select id="search-mode" value={mode} onChange={(event) => {
        setMode(event.target.value);
        setFailure("");
      }}>
        <option value="any">Toutes les dates</option>
        <option value="day">Un jour précis</option>
        <option value="range">Une période</option>
      </select>
      {mode !== "any" && (
        <>
          <label htmlFor="search-from">{mode === "day" ? "Jour" : "Du"}</label>
          <input id="search-from" type="date" min={minDate} max={maxDate} value={from} required
            onChange={(event) => setFrom(event.target.value)} />
        </>
      )}
      {mode === "range" && (
        <>
          <label htmlFor="search-to">Au (inclus)</label>
          <input id="search-to" type="date" min={from || minDate} max={maxDate} value={to} required
            onChange={(event) => setTo(event.target.value)} />
        </>
      )}
      {failure && <p className="error" role="alert">{failure}</p>}
      <button type="submit" className="primary" disabled={!keywords.trim() && (mode === "any" || !from)}>
        <Search size={16} aria-hidden /> Trouver
      </button>
    </form>
  );
}

export function BackButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" className="quiet mobile-back" onClick={onClick}>
      <ArrowLeft size={17} aria-hidden /> {children}
    </button>
  );
}

export function NoteResults({ client, space, folder, folders, selected, view, criteria, onOpen }: {
  client: SupabaseClient;
  space: string;
  folder: string | null;
  folders: Folder[];
  selected: string | null;
  view: "folder" | "search" | "trash";
  criteria: SearchCriteria | null;
  onOpen: (note: NoteSummary) => void;
}) {
  const [rows, setRows] = useState<NoteSummary[]>([]);
  const [page, setPage] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [failure, setFailure] = useState("");
  const ready = view !== "search" || Boolean(criteria);

  useEffect(() => {
    if (!ready) return;
    let current = true;
    setLoading(true);
    setFailure("");
    const args = { p_space: space, p_offset: page * pageSize };
    const request = view === "search" && criteria
      ? call<NoteSummary[]>(client, "search_notes", {
        ...args, p_keywords: criteria.keywords, p_from: criteria.from, p_to: criteria.to,
      })
      : call<NoteSummary[]>(client, "folder_notes", { ...args, p_folder: folder, p_trash: view === "trash" });

    request.then((notes) => {
      if (!current) return;
      setRows((previous) => [...previous.slice(0, page * pageSize), ...notes.slice(0, pageSize)]);
      setMore(notes.length > pageSize);
    }).catch((failure) => {
      if (current) setFailure(message(failure));
    }).finally(() => {
      if (current) setLoading(false);
    });

    return () => { current = false; };
  }, [client, space, folder, view, criteria, page, ready, attempt]);

  if (!ready) return <p className="pane-hint">Saisis un mot-clé ou choisis une date.</p>;

  return (
    <div className="note-results" aria-busy={loading}>
      {rows.length > 0 && (
        <ul className="note-list">
          {rows.map((note) => (
            <li key={note.id}>
              <button type="button" className="note-option" aria-current={selected === note.id ? "page" : undefined}
                onClick={() => onOpen(note)}>
                <span className="note-option-heading">
                  <FileText size={16} aria-hidden />
                  <strong>{note.title}</strong>
                </span>
                {view !== "folder" && <span className="note-option-path">{folderLabel(folders, note.folder_id)}</span>}
                {note.excerpt.trim() !== note.title && <span className="note-excerpt">{note.excerpt}</span>}
                <time dateTime={note.activity_date}>{formatDay(note.activity_date)}</time>
              </button>
            </li>
          ))}
        </ul>
      )}
      {loading && <p className="pane-hint" role="status">Chargement des notes…</p>}
      {failure && <div className="pane-hint">
        <p className="error" role="alert">{failure}</p>
        <button type="button" className="quiet" onClick={() => setAttempt((value) => value + 1)}>Réessayer</button>
      </div>}
      {!rows.length && !loading && !failure && (
        <p className="pane-hint">{view === "search" ? "Aucune note ne correspond à la recherche."
          : view === "trash" ? "La corbeille est vide." : "Aucune note ici pour l’instant."}</p>
      )}
      {more && !loading && !failure && (
        <button type="button" className="quiet more-notes" onClick={() => setPage((value) => value + 1)}>Afficher plus</button>
      )}
    </div>
  );
}
