"use client";

import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { useEffect, useState } from "react";
import { errorText, isConfigured, supabase } from "@/lib/supabase";
import { Brand, Snow } from "./Decorations";

/** Shows a login form until the quizmaster is signed in, then renders the page. */
export function HostGate({ children }: { children: (session: Session) => React.ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    if (!isConfigured()) {
      setSession(null);
      return;
    }
    const sb = supabase();
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) {
    return <div className="flex min-h-dvh items-center justify-center text-cream/50">Laden…</div>;
  }
  if (!isConfigured()) {
    return (
      <Shell>
        <p className="text-cream/80">
          De koppeling met Supabase is nog niet ingesteld. Vul in Vercel de omgevingsvariabelen
          <code className="mx-1 text-gold">NEXT_PUBLIC_SUPABASE_URL</code> en
          <code className="mx-1 text-gold">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> in.
        </p>
      </Shell>
    );
  }
  if (!session || session.user.is_anonymous) {
    return <Login />;
  }
  return <>{children(session)}</>;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center px-6">
      <Snow density={40} />
      <div className="relative z-10 w-full max-w-sm animate-rise text-center">
        <Brand size="md" />
        <div className="glass mt-8 rounded-3xl p-6 text-left">{children}</div>
        <Link href="/" className="mt-6 inline-block text-sm text-cream/40 hover:text-cream/80">
          Naar de deelnamepagina
        </Link>
      </div>
    </main>
  );
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Shell>
      <h1 className="mb-4 font-display text-2xl">Inloggen als quizmaster</h1>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          const sb = supabase();
          await sb.auth.signOut({ scope: "local" });
          const { error } = await sb.auth.signInWithPassword({ email, password });
          setBusy(false);
          if (error) setError(errorText(error));
        }}
      >
        <div>
          <label className="label" htmlFor="email">
            E-mailadres
          </label>
          <input id="email" type="email" className="input" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="password">
            Wachtwoord
          </label>
          <input
            id="password"
            type="password"
            className="input"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {error ? <p className="text-sm text-berry-2">{error}</p> : null}
        <button className="btn btn-gold w-full" disabled={busy || !email || !password}>
          {busy ? "Bezig…" : "Inloggen"}
        </button>
      </form>
    </Shell>
  );
}

export function HostHeader({ title, back }: { title?: string; back?: { href: string; label: string } }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
      <div className="flex items-center gap-5">
        <Link href="/host">
          <Brand size="sm" />
        </Link>
        {back ? (
          <Link href={back.href} className="text-sm text-cream/60 hover:text-cream">
            ← {back.label}
          </Link>
        ) : null}
        {title ? <span className="font-display text-lg text-cream/90">{title}</span> : null}
      </div>
      <button className="text-sm text-cream/50 hover:text-cream" onClick={() => supabase().auth.signOut()}>
        Uitloggen
      </button>
    </header>
  );
}
