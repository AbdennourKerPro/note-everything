"use client";

import { useEffect, useState } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { call, errorCode, getClient, message, type Workspace } from "./data";
import { clearDrafts } from "./drafts";
import { DailyLog } from "./daily-log";

export function NoteApp() {
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [authError, setAuthError] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (query.has("error")) {
      setAuthError("GitHub sign-in did not finish. Try signing in again.");
      history.replaceState(null, "", location.pathname);
    }
    const backend = getClient();
    setClient(backend);
    if (!backend) {
      setReady(true);
      return;
    }
    const { data: { subscription } } = backend.auth.onAuthStateChange((_event, current) => {
      if (current && query.has("code")) {
        try {
          const savedQuery = sessionStorage.getItem("note-everything:return");
          if (savedQuery) history.replaceState(null, "", location.pathname + savedQuery);
          sessionStorage.removeItem("note-everything:return");
        } catch {
          // The app can open today's log without a saved return location.
        }
      }
      if (!current && query.has("code")) {
        setAuthError("The sign-in link has expired. Try signing in again.");
      }
      query.delete("code");
      setSession(current);
      setReady(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  async function signIn() {
    if (!client) return;
    setAuthError("");
    setSigningIn(true);
    try {
      const current = new URLSearchParams(location.search);
      current.delete("code");
      sessionStorage.setItem("note-everything:return", current.size ? "?" + current : "");
    } catch {
      // The OAuth return URL remains usable when session storage is disabled.
    }
    const { error } = await client.auth.signInWithOAuth({
      provider: "github",
      options: { redirectTo: location.origin + location.pathname },
    }).catch(() => ({ error: true }));
    if (error) {
      setAuthError("Couldn’t open GitHub sign-in. Check the provider settings and retry.");
      setSigningIn(false);
    }
  }

  async function signOut() {
    if (!client || !session) return;
    setSigningOut(true);
    setAuthError("");
    const { error } = await client.auth.signOut({ scope: "local" }).catch(() => ({ error: true }));
    if (error) {
      setAuthError("Couldn’t sign out. Check your connection and retry.");
    } else {
      clearDrafts(session.user.id);
      setSigningIn(false);
    }
    setSigningOut(false);
  }

  return (
    <main className="shell">
      <header className="site-header">
        <p className="brand">Note Everything</p>
        {session && (
          <button type="button" className="quiet" onClick={signOut} disabled={signingOut}>
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        )}
      </header>
      {authError && <p className="error" role="alert">{authError}</p>}
      {!ready ? (
        <p role="status">Opening your log…</p>
      ) : !client ? (
        <section className="intro">
          <h1>Connect your daily log</h1>
          <p>Set the Supabase project URL and publishable key, then rebuild the app.</p>
        </section>
      ) : !session ? (
        <section className="intro">
          <h1>Your daily log</h1>
          <p>Keep a record of what you did, at work and at home.</p>
          <button type="button" className="primary" onClick={signIn} disabled={signingIn}>
            {signingIn ? "Opening GitHub…" : "Sign in with GitHub"}
          </button>
        </section>
      ) : (
        <WorkspaceGate key={session.user.id} client={client} owner={session.user.id} />
      )}
    </main>
  );
}

function WorkspaceGate({ client, owner }: { client: SupabaseClient; owner: string }) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [needsEnrollment, setNeedsEnrollment] = useState(false);
  const [timezone, setTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    call<Workspace>(client, "workspace").then((value) => {
      if (current) setWorkspace(value);
    }).catch((failure) => {
      if (!current) return;
      setNeedsEnrollment(errorCode(failure) === "42501");
      setError(message(failure));
    });
    return () => { current = false; };
  }, [client, attempt]);

  async function confirmTimezone(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      setWorkspace(await call<Workspace>(client, "workspace", { p_timezone: timezone }));
    } catch (failure) {
      setError(message(failure));
    } finally {
      setSaving(false);
    }
  }

  if (!workspace) {
    if (!error) return <p role="status">Loading your spaces…</p>;
    return (
      <section className="intro">
        <h1>{needsEnrollment ? "Owner access required" : "Couldn’t open your spaces"}</h1>
        <p role="alert">{error}</p>
        <button type="button" onClick={() => { setError(""); setAttempt(attempt + 1); }}>
          Retry
        </button>
      </section>
    );
  }
  if (!workspace.timezone) {
    return (
      <section className="intro">
        <h1>Set your timezone</h1>
        <p>Use this timezone to decide when each day starts in your log.</p>
        <form className="setup" onSubmit={confirmTimezone}>
          <label htmlFor="timezone">Timezone</label>
          <input id="timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)}
            list="timezones" required disabled={saving} />
          <datalist id="timezones">
            {["UTC", ...Intl.supportedValuesOf("timeZone")].map((zone) => <option key={zone} value={zone} />)}
          </datalist>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" className="primary" disabled={saving}>
            {saving ? "Setting up…" : "Open my log"}
          </button>
        </form>
      </section>
    );
  }
  return <DailyLog client={client} owner={owner} spaces={workspace.spaces} timezone={workspace.timezone} />;
}
