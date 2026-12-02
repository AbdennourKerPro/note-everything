import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BookOpen, FilePlus2, FolderPlus, Settings2 } from "lucide-react";
import { call, dayInZone, folderLabel, folderTrail, message, type Folder, type Note, type Space } from "./data";
import { FolderForm, FolderSidebar } from "./folders";
import { BackButton, NoteResults, SearchForm, type SearchCriteria } from "./note-browser";
import { CaptureNote, EditNote } from "./note-forms";

type Route = {
  kind: Space["kind"];
  folder: string | null;
  view: "folder" | "search" | "trash";
  note: string | null;
  compose: boolean;
  showList: boolean;
};

function uuid(value: string | null) {
  return value && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : null;
}

function readRoute(): Route {
  const params = new URLSearchParams(location.search);
  const view = params.get("view");
  const folder = uuid(params.get("folder"));
  return {
    kind: params.get("space") === "personal" ? "personal" : "work",
    folder,
    view: view === "trash" || view === "search" ? view : "folder",
    note: uuid(params.get("note")),
    compose: params.get("new") === "1",
    showList: params.get("panel") === "notes" || (Boolean(folder || view) && params.get("panel") !== "folders"),
  };
}

export function Notebook({ client, owner, spaces, timezone }: {
  client: SupabaseClient; owner: string; spaces: Space[]; timezone: string;
}) {
  const [route, setRoute] = useState(readRoute);
  const space = spaces.find((item) => item.kind === route.kind);

  useEffect(() => {
    const restoreRoute = () => setRoute(readRoute());
    addEventListener("popstate", restoreRoute);
    return () => removeEventListener("popstate", restoreRoute);
  }, []);

  function navigate(next: Partial<Route>) {
    const target = { ...route, ...next };
    const params = new URLSearchParams({ space: target.kind, panel: target.showList ? "notes" : "folders" });
    if (target.folder) params.set("folder", target.folder);
    if (target.view !== "folder") params.set("view", target.view);
    if (target.note) params.set("note", target.note);
    else if (target.compose) params.set("new", "1");
    history.pushState(null, "", "?" + params);
    setRoute(target);
  }

  if (!space) return <p className="pane-hint" role="alert">Cet espace est indisponible. Reconnecte-toi pour réessayer.</p>;

  return (
    <NotebookSpace key={space.id} client={client} owner={owner} space={space} spaces={spaces}
      timezone={timezone} route={route} navigate={navigate} />
  );
}

function NotebookSpace({ client, owner, spaces, space, timezone, route, navigate }: {
  client: SupabaseClient;
  owner: string;
  spaces: Space[];
  space: Space;
  timezone: string;
  route: Route;
  navigate: (next: Partial<Route>) => void;
}) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(true);
  const [folderError, setFolderError] = useState("");
  const [folderRevision, setFolderRevision] = useState(0);
  const [noteRevision, setNoteRevision] = useState(0);
  const [folderForm, setFolderForm] = useState<"new" | "edit" | null>(null);
  const [criteria, setCriteria] = useState<SearchCriteria | null>(null);
  const currentFolder = folders.find(({ id }) => id === route.folder);
  const isFolder = route.view === "folder";
  const missingFolder = isFolder && Boolean(route.folder && !currentFolder && !loadingFolders && !folderError);
  const showEditor = Boolean(route.note || (isFolder && route.compose && !missingFolder));
  const resultScope = isFolder ? route.folder ?? "root" : route.view;
  const title = route.view === "search" ? "Recherche" : route.view === "trash" ? "Corbeille"
    : currentFolder?.name ?? (route.folder && loadingFolders ? "Dossier" : "Racine");

  useEffect(() => {
    let current = true;
    setLoadingFolders(true);
    setFolderError("");
    call<Folder[]>(client, "list_folders", { p_space: space.id }).then((result) => {
      if (current) setFolders(result);
    }).catch((failure) => {
      if (current) setFolderError(message(failure));
    }).finally(() => {
      if (current) setLoadingFolders(false);
    });
    return () => { current = false; };
  }, [client, space.id, folderRevision]);

  function openView(view: Route["view"], folder: string | null = null) {
    setFolderForm(null);
    navigate({ view, folder, note: null, compose: false, showList: true });
  }

  function folderSaved(folder: Folder) {
    setFolders((existing) => [...existing.filter(({ id }) => id !== folder.id), folder]);
    setFolderForm(null);
    navigate({ view: "folder", folder: folder.id, note: null, compose: false, showList: true });
  }

  function noteSaved(note: Note, open: boolean) {
    setNoteRevision((value) => value + 1);
    if (open) navigate({ note: note.id, folder: note.folder_id, compose: false, showList: true });
  }

  function closeNote() {
    navigate({ note: null, compose: false, showList: true });
  }

  const folderPath = folderTrail(folders, route.folder);
  const formFolder = folderForm === "edit" ? currentFolder : undefined;

  return (
    <div className="notebook" data-panel={showEditor ? "editor" : route.showList ? "notes" : "folders"}>
      <FolderSidebar spaces={spaces} space={space.kind} folders={folders} selected={route.folder} view={route.view}
        loading={loadingFolders} error={folderError} onRetry={() => setFolderRevision((value) => value + 1)}
        onSpace={(kind) => navigate({ kind, folder: null, view: "folder", note: null, compose: false, showList: false })}
        onFolder={(id) => openView("folder", id)} onSearch={() => openView("search")}
        onTrash={() => openView("trash")} onCreate={() => {
          openView("folder");
          setFolderForm("new");
        }} />
      <section className="list-pane pane" aria-labelledby="current-view">
        <BackButton onClick={() => navigate({ showList: false, note: null, compose: false })}>Dossiers</BackButton>
        <div className="list-header">
          {folderPath.length > 1 && <p className="breadcrumb">{folderLabel(folders, currentFolder?.parent_id ?? null)}</p>}
          <h1 id="current-view">{title}</h1>
          {isFolder && !missingFolder && (
            <div className="list-actions">
              <button type="button" className="primary" onClick={() => {
                setFolderForm(null);
                navigate({ note: null, compose: true, showList: true });
              }}>
                <FilePlus2 size={17} aria-hidden /> Nouvelle note
              </button>
              <button type="button" className="icon-btn" aria-label="Nouveau sous-dossier" title="Nouveau sous-dossier"
                disabled={loadingFolders || Boolean(folderError)} onClick={() => setFolderForm(folderForm === "new" ? null : "new")}>
                <FolderPlus size={18} aria-hidden />
              </button>
              {currentFolder && (
                <button type="button" className="icon-btn" aria-label="Modifier le dossier" title="Modifier le dossier"
                  onClick={() => setFolderForm(folderForm === "edit" ? null : "edit")}>
                  <Settings2 size={18} aria-hidden />
                </button>
              )}
            </div>
          )}
        </div>
        {isFolder && folderForm && (folderForm === "new" || formFolder) && (
          <FolderForm key={(route.folder ?? "root") + folderForm} client={client} space={space.id} folders={folders}
            parentId={formFolder ? formFolder.parent_id : route.folder} folder={formFolder}
            onClose={() => setFolderForm(null)} onSaved={folderSaved} onConflict={() => setFolderRevision((value) => value + 1)} />
        )}
        {route.view === "search" && <SearchForm value={criteria} onSearch={(value) => {
          setCriteria(value);
          setNoteRevision((revision) => revision + 1);
          closeNote();
        }} />}
        {missingFolder ? (
          <div className="pane-hint">
            <p role="alert">Ce dossier est introuvable.</p>
            <button type="button" onClick={() => openView("folder")}>Ouvrir la racine</button>
          </div>
        ) : (
          <NoteResults key={JSON.stringify([resultScope, criteria, noteRevision])} client={client} space={space.id}
            folder={route.folder} folders={folders} selected={route.note} view={route.view} criteria={criteria}
            onOpen={(note) => navigate({ note: note.id, compose: false, showList: true })} />
        )}
      </section>
      <section className="editor-pane pane" aria-label="Éditeur">
        <BackButton onClick={closeNote}>Notes</BackButton>
        {route.note ? (
          <EditNote key={route.note} client={client} owner={owner} space={space.id} folders={folders} noteId={route.note}
            onClose={closeNote} onChange={() => setNoteRevision((value) => value + 1)} />
        ) : isFolder && route.compose && !missingFolder ? (
          <CaptureNote key={route.folder ?? "root"} client={client} owner={owner} space={space.id} folders={folders}
            folderId={route.folder} day={dayInZone(timezone)} onClose={closeNote} onSave={noteSaved} />
        ) : (
          <div className="editor-empty">
            <BookOpen size={29} strokeWidth={1.4} aria-hidden />
            <p>Choisis une note pour l’ouvrir.</p>
          </div>
        )}
      </section>
    </div>
  );
}
