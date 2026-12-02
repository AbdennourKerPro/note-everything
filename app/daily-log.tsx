import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { call, dayInZone, formatDay, message, type Note, type Space } from "./data";
import { CaptureNote, EditNote } from "./note-forms";

type Route = { kind: Space["kind"]; day: string; trash: boolean; noteId: string | null };
const pageSize = 30;

function readRoute(timezone: string): Route {
  const params = new URLSearchParams(location.search);
  const day = params.get("day") ?? "";
  const note = params.get("note");
  const validDay = /^\d{4}-\d{2}-\d{2}$/.test(day) && !day.startsWith("0000") &&
    new Date(day + "T00:00:00Z").toJSON()?.slice(0, 10) === day;

  return {
    kind: params.get("space") === "personal" ? "personal" : "work",
    day: validDay ? day : dayInZone(timezone),
    trash: params.get("view") === "trash",
    noteId: note && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(note) ? note : null,
  };
}

export function DailyLog({ client, owner, spaces, timezone }: {
  client: SupabaseClient; owner: string; spaces: Space[]; timezone: string;
}) {
  const [route, setRoute] = useState(() => readRoute(timezone));
  const [revision, setRevision] = useState(0);
  const space = spaces.find((item) => item.kind === route.kind);

  useEffect(() => {
    const restoreRoute = () => setRoute(readRoute(timezone));
    addEventListener("popstate", restoreRoute);
    return () => removeEventListener("popstate", restoreRoute);
  }, [timezone]);

  function navigate(next: Partial<Route>) {
    const target = { ...route, ...next };
    const params = new URLSearchParams({ space: target.kind, day: target.day });
    if (target.trash) params.set("view", "trash");
    if (target.noteId) params.set("note", target.noteId);
    history.pushState(null, "", "?" + params);
    setRoute(target);
  }

  function refresh() {
    setRevision((value) => value + 1);
  }

  if (!space) return <p role="alert">This space is unavailable. Try signing in again.</p>;

  return (
    <>
      <nav className="toolbar" aria-label="Daily log">
        <div className="tabs" role="group" aria-label="Space">
          {spaces.map(({ kind }) => (
            <button type="button" key={kind} aria-pressed={kind === route.kind}
              onClick={() => navigate({ kind, noteId: null })}>
              {kind === "work" ? "Work" : "Personal"}
            </button>
          ))}
        </div>
        <button type="button" className="quiet" aria-pressed={route.trash}
          onClick={() => navigate({ trash: !route.trash, noteId: null })}>
          {route.trash ? "Back to daily log" : "Trash"}
        </button>
      </nav>
      <div className="title-row">
        <h1>{route.trash ? "Trash" : formatDay(route.day)}</h1>
        {!route.trash && (
          <div className="date-nav">
            <label className="sr-only" htmlFor="log-day">Log date</label>
            <input id="log-day" type="date" min="0001-01-01" max="9999-12-31" value={route.day}
              onChange={(event) => {
                if (event.target.value && event.target.validity.valid) {
                  navigate({ day: event.target.value, noteId: null });
                }
              }} />
            <button className="quiet" type="button"
              onClick={() => navigate({ day: dayInZone(timezone), noteId: null })}>Today</button>
          </div>
        )}
      </div>
      {route.noteId ? (
        <EditNote key={space.id + ":" + route.noteId} client={client} owner={owner} space={space.id}
          noteId={route.noteId} onClose={() => navigate({ noteId: null })} onChange={refresh} />
      ) : !route.trash && (
        <CaptureNote key={space.id + ":" + route.day} client={client} owner={owner} space={space.id}
          day={route.day} onSave={refresh} />
      )}
      <NoteList key={[space.id, route.day, route.trash].join(":")} client={client} space={space.id}
        day={route.day} trash={route.trash} revision={revision}
        onOpen={(noteId) => navigate({ noteId })} />
    </>
  );
}

function NoteList({ client, space, day, trash, revision, onOpen }: {
  client: SupabaseClient; space: string; day: string; trash: boolean;
  revision: number; onOpen: (noteId: string) => void;
}) {
  const [rows, setRows] = useState<Note[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    setLoadingMore(false);
    call<Note[]>(client, "list_notes", { p_space: space, p_day: day, p_trash: trash })
      .then((notes) => {
        if (!current) return;
        setRows(notes.slice(0, pageSize));
        setMore(notes.length > pageSize);
      })
      .catch((failure) => { if (current) setError(message(failure)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [client, space, day, trash, revision, attempt]);

  async function loadMore() {
    const last = rows.at(-1);
    if (!last) return;
    setLoadingMore(true);
    setError("");
    try {
      const notes = await call<Note[]>(client, "list_notes", {
        p_space: space, p_day: day, p_trash: trash, p_before_time: last.created_at, p_before_id: last.id,
      });
      setRows((current) => current.at(-1)?.id === last.id ? [...current, ...notes.slice(0, pageSize)] : current);
      setMore(notes.length > pageSize);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <section className="history" aria-labelledby="history-title">
      <h2 id="history-title">{trash ? "Trashed notes" : "Notes for this day"}</h2>
      {loading && <p role="status">Loading notes…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {error && !rows.length && (
        <button className="quiet" type="button" onClick={() => setAttempt(attempt + 1)}>Retry</button>
      )}
      {!loading && !error && !rows.length && <p className="muted">{trash ? "Trash is empty." : "No notes yet."}</p>}
      {rows.length > 0 && (
        <ul className="note-list">
          {rows.map((note) => (
            <li key={note.id}>
              <button type="button" className="note-link" onClick={() => onOpen(note.id)}>
                <span>{note.body.split("\n").find((line) => line.trim())?.trim()}</span>
                {trash && <time dateTime={note.activity_date}>{formatDay(note.activity_date)}</time>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {more && !loading && (
        <button type="button" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? "Loading…" : "Load more notes"}
        </button>
      )}
    </section>
  );
}
