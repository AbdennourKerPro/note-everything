import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type Space = { id: string; kind: "work" | "personal" };
export type Workspace = {
  timezone: string | null;
  today: string | null;
  spaces: Space[];
};
export type Note = {
  id: string;
  body: string;
  activity_date: string;
  created_at: string;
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
  if (code === "PGRST106") return "Add notes_api to Exposed schemas in Supabase.";
  if (code === "PGRST202") return "Run the daily log migration in Supabase and retry.";
  if (code === "42501") return "This account needs owner access. Check its enrollment in Supabase.";
  if (code === "22023") return "Choose a valid timezone from the list.";
  return "Couldn’t reach or save to the daily log. Check your connection and retry.";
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
  return new Intl.DateTimeFormat("en", {
    weekday: "long", month: "long", day: "numeric", timeZone: "UTC",
  }).format(new Date(day + "T12:00:00Z"));
}
