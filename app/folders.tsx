import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ChevronRight, Folder, FolderOpen, Layers, Plus, Search, Trash2 } from "lucide-react";
import { call, errorCode, folderTrail, message, type Folder as NotebookFolder, type Space } from "./data";

const spaceLabel = { work: "Travail", personal: "Personnel" };

export function FolderSidebar({ spaces, space, folders, selected, view, loading, error,
  onRetry, onSpace, onFolder, onSearch, onTrash, onCreate }: {
  spaces: Space[];
  space: Space["kind"];
  folders: NotebookFolder[];
  selected: string | null;
  view: "folder" | "search" | "trash";
  loading: boolean;
  error: string;
  onRetry: () => void;
  onSpace: (kind: Space["kind"]) => void;
  onFolder: (id: string | null) => void;
  onSearch: () => void;
  onTrash: () => void;
  onCreate: () => void;
}) {
  const [expansions, setExpansions] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const path = folderTrail(folders, selected);
    if (!path.length) return;
    setExpansions((previous) => ({
      ...previous,
      ...Object.fromEntries(path.map(({ id }) => [id, true])),
    }));
  }, [folders, selected]);

  const groups = new Map<string | null, NotebookFolder[]>();
  for (const folder of folders) {
    const siblings = groups.get(folder.parent_id) ?? [];
    siblings.push(folder);
    groups.set(folder.parent_id, siblings);
  }
  const alphabetical = new Intl.Collator("fr", { sensitivity: "base" });
  for (const siblings of groups.values()) siblings.sort((a, b) => alphabetical.compare(a.name, b.name));

  function tree(parent: string | null, depth: number) {
    const children = groups.get(parent);
    if (!children?.length) return null;
    return (
      <ul className="folder-tree">
        {children.map((folder) => {
          const hasChildren = groups.has(folder.id);
          const isOpen = expansions[folder.id] ?? false;
          const isSelected = view === "folder" && selected === folder.id;
          const Icon = isOpen ? FolderOpen : Folder;
          return (
            <li key={folder.id}>
              <div className="tree-line" style={{ paddingInlineStart: Math.min(depth, 7) * 13 }}>
                {hasChildren ? (
                  <button type="button" className="icon-btn disclosure" aria-expanded={isOpen}
                    aria-label={(isOpen ? "Replier " : "Déplier ") + folder.name}
                    onClick={() => setExpansions((previous) => ({ ...previous, [folder.id]: !isOpen }))}>
                    <ChevronRight size={15} aria-hidden />
                  </button>
                ) : <span className="tree-spacer" aria-hidden />}
                <button type="button" className="tree-node" aria-current={isSelected ? "page" : undefined}
                  title={folder.name} onClick={() => onFolder(folder.id)}>
                  <Icon size={17} aria-hidden />
                  <span>{folder.name}</span>
                </button>
              </div>
              {isOpen && tree(folder.id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <nav className="folder-sidebar pane" aria-label="Espaces et dossiers">
      <label className="space-label" htmlFor="active-space">Espace</label>
      <select className="space-select" id="active-space" value={space} onChange={(event) => onSpace(event.target.value as Space["kind"])}>
        {spaces.map(({ kind }) => <option key={kind} value={kind}>{spaceLabel[kind]}</option>)}
      </select>
      <button type="button" className="side-search" aria-current={view === "search" ? "page" : undefined} onClick={onSearch}>
        <Search size={17} aria-hidden /> Rechercher
      </button>
      <div className="folder-section">
        <div className="side-section-header">
          <h2>Dossiers</h2>
          <button type="button" className="icon-btn" aria-label="Nouveau dossier à la racine" title="Nouveau dossier à la racine"
            disabled={loading || Boolean(error)} onClick={onCreate}>
            <Plus size={19} aria-hidden />
          </button>
        </div>
        <button type="button" className="side-link" aria-current={view === "folder" && !selected ? "page" : undefined}
          onClick={() => onFolder(null)}>
          <Layers size={17} aria-hidden /> Racine
        </button>
        {loading && <p className="pane-hint" role="status">Chargement des dossiers…</p>}
        {error && <div className="pane-hint">
          <p className="error" role="alert">{error}</p>
          <button type="button" className="quiet" onClick={onRetry}>Réessayer</button>
        </div>}
        {tree(null, 0)}
      </div>
      <button type="button" className="side-link side-trash" aria-current={view === "trash" ? "page" : undefined} onClick={onTrash}>
        <Trash2 size={17} aria-hidden /> Corbeille
      </button>
    </nav>
  );
}

export function FolderOptions({ folders, exclude }: { folders: NotebookFolder[]; exclude?: string }) {
  const paths = folders.map((folder) => ({ folder, path: folderTrail(folders, folder.id) }))
    .filter(({ path }) => !path.some((part) => part.id === exclude))
    .map(({ folder, path }) => ({ id: folder.id, label: path.map(({ name }) => name).join(" / ") }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));

  return (
    <>
      <option value="">Racine</option>
      {paths.map(({ id, label }) => <option value={id} key={id}>{label}</option>)}
    </>
  );
}

export function FolderForm({ client, space, folders, parentId, folder, onClose, onSaved, onConflict }: {
  client: SupabaseClient;
  space: string;
  folders: NotebookFolder[];
  parentId: string | null;
  folder?: NotebookFolder;
  onClose: () => void;
  onSaved: (folder: NotebookFolder) => void;
  onConflict: () => void;
}) {
  const [name, setName] = useState(folder?.name ?? "");
  const [parent, setParent] = useState(parentId ?? "");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setFailure("");
    try {
      const result = await call<NotebookFolder | null>(client, folder ? "change_folder" : "add_folder", {
        p_space: space, p_parent: parent || null, p_name: name.trim(),
        ...(folder && { p_id: folder.id, p_version: folder.version }),
      });
      if (!mounted.current) return;
      if (result) onSaved(result);
      else {
        setFailure("Ce dossier a changé depuis son ouverture. Ferme l’édition et vérifie son nouvel emplacement.");
        onConflict();
      }
    } catch (error) {
      const code = errorCode(error);
      if (code === "23505") setFailure("Ce nom est déjà utilisé dans le dossier parent.");
      else if (code === "22023") setFailure("Un dossier ne peut pas être déplacé dans l’un de ses sous-dossiers.");
      else setFailure(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="inline-form folder-form" onSubmit={submit}
      aria-label={folder ? "Modifier le dossier" : "Nouveau dossier"}>
      <label htmlFor="folder-name">Nom du dossier</label>
      <input id="folder-name" autoFocus maxLength={120} required value={name} disabled={busy}
        onChange={(event) => setName(event.target.value)} />
      <label htmlFor="folder-parent">Dossier parent</label>
      <select id="folder-parent" value={parent} disabled={busy} onChange={(event) => setParent(event.target.value)}>
        <FolderOptions folders={folders} exclude={folder?.id} />
      </select>
      {failure && <p className="error" role="alert">{failure}</p>}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={busy || !name.trim()}>{folder ? "Enregistrer" : "Créer"}</button>
        <button type="button" className="quiet" disabled={busy} onClick={onClose}>Annuler</button>
      </div>
    </form>
  );
}
