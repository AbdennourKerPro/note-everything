"use client";

import { useEffect, useState } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { call, errorCode, getClient, message, type Workspace } from "./data";
import { clearDrafts } from "./drafts";
import { Notebook } from "./notebook";
import { BookOpen, LogOut } from "lucide-react";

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
      setAuthError("La connexion à GitHub a été interrompue. Réessaie.");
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
        setAuthError("Le lien de connexion a expiré. Réessaie.");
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
      setAuthError("Impossible d’ouvrir GitHub. Vérifie les réglages de connexion et réessaie.");
      setSigningIn(false);
    }
  }

  async function signOut() {
    if (!client || !session) return;
    setSigningOut(true);
    setAuthError("");
    const { error } = await client.auth.signOut({ scope: "local" }).catch(() => ({ error: true }));
    if (error) {
      setAuthError("Impossible de te déconnecter. Vérifie ta connexion et réessaie.");
    } else {
      clearDrafts(session.user.id);
      setSigningIn(false);
    }
    setSigningOut(false);
  }

  return (
    <main className={session ? "shell app-shell" : "shell"}>
      <header className="site-header">
        <p className="brand"><BookOpen size={22} strokeWidth={1.8} aria-hidden /> Note Everything</p>
        {session && (
          <button type="button" className="quiet" onClick={signOut} disabled={signingOut}>
            <LogOut size={17} aria-hidden /> {signingOut ? "Déconnexion…" : "Se déconnecter"}
          </button>
        )}
      </header>
      {authError && <p className="error" role="alert">{authError}</p>}
      {!ready ? (
        <p role="status">Ouverture du carnet…</p>
      ) : !client ? (
        <section className="intro">
          <h1>Connecter le carnet</h1>
          <p>Configure l’URL et la clé publiable de ton projet Supabase, puis relance le build.</p>
        </section>
      ) : !session ? (
        <section className="intro">
          <h1>Ton carnet de notes</h1>
          <p>Tes notes de travail et tes notes personnelles, chacune dans son espace.</p>
          <button type="button" className="primary" onClick={signIn} disabled={signingIn}>
            {signingIn ? "Ouverture de GitHub…" : "Se connecter avec GitHub"}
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
      setError(errorCode(failure) === "22023" ? "Choisis un fuseau horaire valide." : message(failure));
    } finally {
      setSaving(false);
    }
  }

  if (!workspace) {
    if (!error) return <p role="status">Chargement des espaces…</p>;
    return (
      <section className="intro">
        <h1>{needsEnrollment ? "Accès propriétaire requis" : "Impossible d’ouvrir tes espaces"}</h1>
        <p role="alert">{error}</p>
        <button type="button" onClick={() => { setError(""); setAttempt(attempt + 1); }}>
          Réessayer
        </button>
      </section>
    );
  }
  if (!workspace.timezone) {
    return (
      <section className="intro">
        <h1>Choisis ton fuseau horaire</h1>
        <p>Ce fuseau détermine la date attribuée aux nouvelles notes.</p>
        <form className="setup" onSubmit={confirmTimezone}>
          <label htmlFor="timezone">Fuseau horaire</label>
          <input id="timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)}
            list="timezones" required disabled={saving} />
          <datalist id="timezones">
            {["UTC", ...Intl.supportedValuesOf("timeZone")].map((zone) => <option key={zone} value={zone} />)}
          </datalist>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" className="primary" disabled={saving}>
            {saving ? "Configuration…" : "Ouvrir mon carnet"}
          </button>
        </form>
      </section>
    );
  }
  return <Notebook client={client} owner={owner} spaces={workspace.spaces} timezone={workspace.timezone} />;
}
