"use client";

import { useCallback } from "react";
import { useLiveState } from "./live";
import { supabase } from "./supabase";
import type { HostState } from "./types";

/** Live state for the quizmaster's control panel and the big screen. */
export function useHostState(sessionId: string, channelPrefix: string) {
  const load = useCallback(async () => {
    const { data, error } = await supabase().rpc("get_host_state", { p_session: sessionId });
    if (error) throw error;
    return data as HostState;
  }, [sessionId]);
  return useLiveState(load, {
    channel: `${channelPrefix}-${sessionId}`,
    tables: [
      { table: "game_sessions", filter: `id=eq.${sessionId}` },
      { table: "players", filter: `session_id=eq.${sessionId}` },
      { table: "answers", filter: `session_id=eq.${sessionId}` },
    ],
    pollMs: 5000,
  });
}

export async function hostAction(sessionId: string, action: string, payload: Record<string, unknown> = {}) {
  const { error } = await supabase().rpc("host_action", { p_session: sessionId, p_action: action, p_payload: payload });
  if (error) throw error;
}

export function joinUrl(code: string) {
  if (typeof window === "undefined") return `/p/${code}`;
  return `${window.location.origin}/p/${code}`;
}

export function displayHost() {
  if (typeof window === "undefined") return "";
  return window.location.host;
}
