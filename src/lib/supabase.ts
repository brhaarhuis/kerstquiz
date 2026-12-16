"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

export function isConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && supabaseKey());
}

function supabaseKey(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

/** One shared browser client. Sessions are kept in localStorage. */
export function supabase(): SupabaseClient {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = supabaseKey();
    if (!url || !key) {
      throw new Error(
        "Supabase is nog niet ingesteld. Vul NEXT_PUBLIC_SUPABASE_URL en NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in.",
      );
    }
    client = createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true },
      realtime: { params: { eventsPerSecond: 20 } },
    });
  }
  return client;
}

/** Turns a Supabase/Postgres error into a friendly Dutch sentence. */
export function errorText(error: unknown): string {
  if (!error) return "Er ging iets mis.";
  const message =
    typeof error === "object" && error !== null && "message" in error
      ? String((error as { message: unknown }).message)
      : String(error);
  if (/Failed to fetch|NetworkError|network/i.test(message)) {
    return "Geen verbinding. Controleer je internet en probeer het opnieuw.";
  }
  if (/Invalid login credentials/i.test(message)) {
    return "E-mailadres of wachtwoord klopt niet.";
  }
  if (/Anonymous sign-ins are disabled/i.test(message)) {
    return "Meedoen zonder account staat nog uit in Supabase.";
  }
  return message;
}

/** Makes sure the phone has an (anonymous) session, so it can join without an account. */
export async function ensurePlayerAuth(): Promise<string> {
  const sb = supabase();
  const { data } = await sb.auth.getSession();
  if (data.session) return data.session.user.id;
  const { data: signIn, error } = await sb.auth.signInAnonymously();
  if (error || !signIn.user) throw error ?? new Error("Aanmelden mislukt");
  return signIn.user.id;
}
