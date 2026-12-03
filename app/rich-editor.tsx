import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { EditorContent, useEditor, useEditorState, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { closeHistory } from "@tiptap/pm/history";
import { DOMParser, Slice } from "@tiptap/pm/model";
import {
  Bold, CodeXml, FileUp, Heading2, Heading3, Italic, Link2, List, ListChecks, ListOrdered,
  Redo2, Undo2,
} from "lucide-react";
import { allowedLink, markdownToHtml } from "./markdown";

const extensions = [
  StarterKit.configure({
    link: { openOnClick: "whenNotEditable", isAllowedUri: allowedLink },
    trailingNode: false,
  }),
  TaskList,
  TaskItem.configure({
    nested: true,
    a11y: { checkboxLabel: (node) => node.textContent || "Élément de liste à cocher" },
  }),
  TableKit.configure({ table: { renderWrapper: true } }),
];

function documentFromText(body: string): JSONContent {
  return {
    type: "doc",
    content: body.split(/\r?\n/).map((text) => ({
      type: "paragraph",
      ...(text && { content: [{ type: "text", text }] }),
    })),
  };
}

export function RichEditor({ document, body, disabled, readOnly, onChange }: {
  document?: JSONContent | null;
  body: string;
  disabled: boolean;
  readOnly?: boolean;
  onChange: (body: string, document: JSONContent) => void;
}) {
  const [link, setLink] = useState<string | null>(null);
  const [linkError, setLinkError] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const markdownFile = useRef<HTMLInputElement>(null);
  const editor = useEditor({
    extensions,
    content: document ?? documentFromText(body),
    immediatelyRender: false,
    editable: !disabled && !readOnly,
    editorProps: {
      attributes: { "aria-label": "Contenu de la note", "aria-multiline": "true", role: "textbox" },
      handlePaste(view, event) {
        const { state } = view;
        const clipboard = event.clipboardData;
        if (!view.editable || state.selection.$from.parent.type.spec.code || !clipboard
          || clipboard.getData("text/html").includes("data-pm-slice=")) return false;

        const markdown = clipboard.getData("text/markdown");
        const source = markdown || clipboard.getData("text/plain");
        try {
          const html = markdownToHtml(source, !markdown);
          if (!html) return false;
          const template = view.dom.ownerDocument.createElement("template");
          template.innerHTML = html;
          const { content, firstChild, childCount } = DOMParser.fromSchema(state.schema).parse(template.content);
          const open = childCount === 1 && firstChild?.type.name === "paragraph" ? 1 : 0;
          const transaction = state.tr.replaceSelection(new Slice(content, open, open)).scrollIntoView();
          view.dispatch(closeHistory(transaction));
          return true;
        } catch {
          return false;
        }
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getText({ blockSeparator: "\n" }), editor.getJSON()),
  });
  const active = useEditorState({
    editor,
    selector: ({ editor }) => editor && ({
      isEmpty: editor.isEmpty,
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      h2: editor.isActive("heading", { level: 2 }),
      h3: editor.isActive("heading", { level: 3 }),
      bullet: editor.isActive("bulletList"),
      ordered: editor.isActive("orderedList"),
      task: editor.isActive("taskList"),
      code: editor.isActive("codeBlock"),
      link: editor.isActive("link"),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  });

  useEffect(() => {
    if (!editor) return;
    const value = document ?? documentFromText(body);
    if (JSON.stringify(value) !== JSON.stringify(editor.getJSON())) {
      editor.commands.setContent(value, { emitUpdate: false });
    }
  }, [editor, document, body]);

  useEffect(() => {
    editor?.setEditable(!disabled && !readOnly, false);
  }, [editor, disabled, readOnly]);

  if (!editor) return <p className="muted" role="status">Ouverture de l’éditeur…</p>;

  async function importMarkdown(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !editor?.isEditable || importing) return;

    setImportError("");
    if (!/\.(?:md|markdown)$/i.test(file.name)) {
      setImportError("Choisis un fichier .md ou .markdown.");
      return;
    }

    setImporting(true);
    try {
      const source = await file.text();
      if (editor.isDestroyed || !editor.isEditable) return;
      const html = markdownToHtml(source);
      if (!html) {
        setImportError("Le fichier Markdown est vide.");
        return;
      }
      const { doc } = editor.state;
      const from = editor.isEmpty ? 0 : doc.content.size;
      const inserted = editor.chain()
        .insertContentAt({ from, to: doc.content.size }, html)
        .command(({ tr }) => { closeHistory(tr); return true; })
        .focus().run();
      if (!inserted) setImportError("Impossible d’insérer le contenu du fichier Markdown.");
    } catch {
      setImportError("Impossible d’importer ce fichier Markdown.");
    } finally {
      setImporting(false);
    }
  }

  function applyLink() {
    if (!editor || link == null) return;
    const input = link.trim();
    const href = /^[a-z][a-z0-9+.-]*:/i.test(input) ? input : "https://" + input;
    if (!input || !allowedLink(href) || !URL.canParse(href)) {
      setLinkError("Saisis une adresse web ou un lien mailto valide.");
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    setLink(null);
  }

  const tools = [
    { label: "Gras", icon: Bold, pressed: active?.bold, run: () => editor.chain().focus().toggleBold().run() },
    { label: "Italique", icon: Italic, pressed: active?.italic, run: () => editor.chain().focus().toggleItalic().run() },
    { label: "Titre", icon: Heading2, pressed: active?.h2, run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { label: "Sous-titre", icon: Heading3, pressed: active?.h3, run: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
    { label: "Liste à puces", icon: List, pressed: active?.bullet, run: () => editor.chain().focus().toggleBulletList().run() },
    { label: "Liste numérotée", icon: ListOrdered, pressed: active?.ordered, run: () => editor.chain().focus().toggleOrderedList().run() },
    { label: "Liste à cocher", icon: ListChecks, pressed: active?.task, run: () => editor.chain().focus().toggleTaskList().run() },
    { label: "Bloc de code", icon: CodeXml, pressed: active?.code, run: () => editor.chain().focus().toggleCodeBlock().run() },
    {
      label: "Lien", icon: Link2, pressed: active?.link, run: () => {
        setLinkError("");
        setLink(link == null ? editor.getAttributes("link").href ?? "" : null);
      },
    },
  ];

  return (
    <div className="rich-editor">
      {!readOnly && (
        <div className="format-bar" role="group" aria-label="Mise en forme">
          {tools.map(({ label, icon: Icon, pressed, run }) => (
            <button type="button" className="icon-btn" key={label} aria-label={label} title={label}
              aria-pressed={pressed} disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={run}>
              <Icon size={17} aria-hidden />
            </button>
          ))}
          <span className="format-divider" aria-hidden />
          <button type="button" className="icon-btn" aria-label="Annuler" title="Annuler" disabled={disabled || !active?.canUndo}
            onClick={() => editor.chain().focus().undo().run()}><Undo2 size={17} aria-hidden /></button>
          <button type="button" className="icon-btn" aria-label="Rétablir" title="Rétablir" disabled={disabled || !active?.canRedo}
            onClick={() => editor.chain().focus().redo().run()}><Redo2 size={17} aria-hidden /></button>
          <span className="format-divider" aria-hidden />
          <button type="button" disabled={disabled || importing} onClick={() => markdownFile.current?.click()}>
            <FileUp size={17} aria-hidden /> Importer .md
          </button>
          <input ref={markdownFile} type="file" accept=".md,.markdown" hidden onChange={importMarkdown} />
        </div>
      )}
      {!readOnly && importError && <p className="editor-feedback error" role="alert">{importError}</p>}
      {!readOnly && link != null && (
        <div className="inline-form">
          <label htmlFor="note-link">Adresse du lien</label>
          <input id="note-link" type="text" inputMode="url" autoFocus value={link} disabled={disabled}
            onChange={(event) => setLink(event.target.value)} onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                applyLink();
              }
              if (event.key === "Escape") setLink(null);
            }} />
          <div className="form-actions">
            <button type="button" disabled={disabled} onClick={applyLink}>Appliquer</button>
            {active?.link && <button type="button" disabled={disabled} onClick={() => {
              editor.chain().focus().extendMarkRange("link").unsetLink().run();
              setLink(null);
            }}>Retirer le lien</button>}
            <button type="button" className="quiet" onClick={() => setLink(null)}>Fermer</button>
          </div>
          {linkError && <p className="error" role="alert">{linkError}</p>}
        </div>
      )}
      <EditorContent editor={editor} className={active?.isEmpty && !readOnly ? "prose prose-empty" : "prose"} />
    </div>
  );
}
