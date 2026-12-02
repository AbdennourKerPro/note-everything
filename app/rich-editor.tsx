import { useEffect, useState } from "react";
import { EditorContent, useEditor, useEditorState, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import {
  Bold, CodeXml, Heading2, Heading3, Italic, Link2, List, ListChecks, ListOrdered,
  Redo2, Undo2,
} from "lucide-react";

const allowedLink = (url: string) => /^(?:https?:\/\/|mailto:)/i.test(url);
const extensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    link: { openOnClick: "whenNotEditable", isAllowedUri: allowedLink },
    trailingNode: false,
  }),
  TaskList,
  TaskItem.configure({
    nested: true,
    a11y: { checkboxLabel: (node) => node.textContent || "Élément de liste à cocher" },
  }),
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
  const editor = useEditor({
    extensions,
    content: document ?? documentFromText(body),
    immediatelyRender: false,
    editable: !disabled && !readOnly,
    editorProps: { attributes: { "aria-label": "Contenu de la note", "aria-multiline": "true", role: "textbox" } },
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
        </div>
      )}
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
