"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";

interface LiveOptions {
  /** Unique channel name. */
  channel: string;
  /** Tables to listen to, each with an optional realtime filter like "session_id=eq.123". */
  tables: { table: string; filter?: string }[];
  /** Fallback refresh interval, in case a realtime message is missed. */
  pollMs?: number;
  enabled?: boolean;
}

/**
 * Loads state with `load` and reloads it whenever one of the tables changes.
 * The database stays the source of truth: realtime only says "something changed".
 * Also reloads when the phone wakes up or the connection comes back.
 */
export function useLiveState<T>(load: () => Promise<T>, options: LiveOptions) {
  const { channel, tables, pollMs = 4000, enabled = true } = options;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [connected, setConnected] = useState(false);
  const [offset, setOffset] = useState(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);
  const inFlight = useRef(false);
  const again = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Refs coordinate overlapping reloads; the callback itself stays stable.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const refresh = useCallback(async () => {
    if (inFlight.current) {
      again.current = true;
      return;
    }
    inFlight.current = true;
    try {
      const sentAt = Date.now();
      const result = await loadRef.current();
      const receivedAt = Date.now();
      const serverNow = (result as { server_now?: string } | null)?.server_now;
      if (serverNow) {
        // Difference between the server clock and this device, so timers match on every screen.
        const measured = new Date(serverNow).getTime() - (sentAt + receivedAt) / 2;
        setOffset((previous) => (Math.abs(measured - previous) > 1500 ? measured : Math.round((previous * 3 + measured) / 4)));
      }
      setData(result);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      inFlight.current = false;
      if (again.current) {
        again.current = false;
        void refresh();
      }
    }
  }, []);

  // Many changes arrive at once when everyone answers; bundle them.
  const scheduleRefresh = useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      void refresh();
    }, 120);
  }, [refresh]);

  const tablesKey = JSON.stringify(tables);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const sb = supabase();
    const ch = sb.channel(channel);
    for (const t of JSON.parse(tablesKey) as LiveOptions["tables"]) {
      ch.on(
        "postgres_changes",
        { event: "*", schema: "public", table: t.table, ...(t.filter ? { filter: t.filter } : {}) },
        scheduleRefresh,
      );
    }
    ch.subscribe((status) => {
      setConnected(status === "SUBSCRIBED");
      if (status === "SUBSCRIBED") scheduleRefresh();
    });

    const poll = setInterval(() => void refresh(), pollMs);
    const wake = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("focus", wake);
    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("focus", wake);
      void sb.removeChannel(ch);
    };
  }, [channel, tablesKey, pollMs, enabled, refresh, scheduleRefresh]);

  return { data, error, connected, refresh, offset };
}

/** Milliseconds left until `deadline`, updated a few times per second. */
export function useCountdown(deadline: string | null | undefined, offset: number, frozenMs?: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [deadline]);
  if (frozenMs != null) return frozenMs;
  if (!deadline) return null;
  return Math.max(0, new Date(deadline).getTime() - (now + offset));
}
