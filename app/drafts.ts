import type { JSONContent } from "@tiptap/react";

export type Draft = {
  body: string;
  day: string;
  version?: number;
  title?: string;
  folderId?: string | null;
  document?: JSONContent | null;
};
export type Capture = { draft: Draft; pending?: { draft: Draft; id: string } };

const ownerPrefix = (owner: string) => "note-everything:draft:" + owner + ":";

export function draftKey(owner: string, space: string, note = "capture") {
  return ownerPrefix(owner) + space + ":" + note;
}

export function readDraft<T>(key: string, fallback: T): T {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) as T : fallback;
  } catch {
    return fallback;
  }
}

export function writeDraft(key: string, draft?: Draft | Capture) {
  try {
    if (draft) localStorage.setItem(key, JSON.stringify(draft));
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function clearDrafts(owner: string) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(ownerPrefix(owner))) localStorage.removeItem(key);
    }
  } catch {
    // A browser that blocks local storage has no persisted drafts to clear here.
  }
}
