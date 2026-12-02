import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { JSONContent } from "@tiptap/react";

export type Space = { id: string; kind: "work" | "personal" };
export type Folder = { id: string; name: string; parent_id: string | null; version: number };
export type NoteSummary = {
  id: string;
  folder_id: string | null;
  title: string;
  excerpt: string;
  activity_date: string;
};
export type Workspace = {
  timezone: string | null;
  today: string | null;
  spaces: Space[];
};
export type Note = {
  id: string;
  folder_id: string | null;
  title: string;
  body: string;
  document: JSONContent | null;
  activity_date: string;
  version: number;
  trashed_at: string | null;
};

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
let browserClient: SupabaseClient | undefined;

export function getClient() {
  if (!url || !key?.startsWith("sb_publishable_")) return null;
  browserClient ??= createClient(url, key, {
    auth: { flowType: "pkce" },
  });
  return browserClient;
}

export async function call<T>(client: SupabaseClient, name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await client.schema("notes_api").rpc(name, args);
  if (error) throw error;
  return data as T;
}

export function message(error: unknown) {
  const code = errorCode(error);
  if (code === "PGRST106") return "Vérifie que notes_api figure dans les schémas exposés de Supabase.";
  if (code === "PGRST202") return "Applique les migrations du carnet dans Supabase, puis réessaie.";
  if (code === "42501") return "Ce compte doit être autorisé à accéder au carnet.";
  if (code === "23503") return "Le dossier de destination n’est plus disponible.";
  return "Impossible de joindre le carnet. Vérifie ta connexion et réessaie.";
}

export function errorCode(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error ? error.code : null;
}

export function dayInZone(timezone: string) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (name: string) => parts.find(({ type }) => type === name)?.value;
  return [part("year"), part("month"), part("day")].join("-");
}

export function formatDay(day: string) {
  return new Intl.DateTimeFormat("fr", {
    year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
  }).format(new Date(day + "T12:00:00Z"));
}

export function titleFor(title: string, body: string) {
  return title.trim() || body.trim().split("\n")[0]?.trim().slice(0, 200) || "Sans titre";
}

export function folderTrail(folders: Folder[], id: string | null) {
  const map = new Map(folders.map((folder) => [folder.id, folder]));
  const path: Folder[] = [];
  for (let folder = id && map.get(id); folder; folder = folder.parent_id && map.get(folder.parent_id)) {
    path.unshift(folder);
  }
  return path;
}

export function folderLabel(folders: Folder[], id: string | null) {
  return folderTrail(folders, id).map((folder) => folder.name).join(" / ") || "Racine";
}
