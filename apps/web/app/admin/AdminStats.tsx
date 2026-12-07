"use client";

import { useCallback, useEffect, useState } from "react";

interface Stats {
  players: number;
  newLast7Days: number;
  signedInLast24h: number;
  signedInLast7Days: number;
  playedLast7Days: number;
  runsLast7Days: number;
  runsTotal: number;
  at: string;
}

const API = process.env.NEXT_PUBLIC_API_URL ?? "/api";
const KEY = "degen-admin-token";

const ROWS: Array<[keyof Stats, string]> = [
  ["players", "Wallet players (all time)"],
  ["newLast7Days", "New wallets, last 7 days"],
  ["signedInLast24h", "Signed in, last 24 hours"],
  ["signedInLast7Days", "Signed in, last 7 days"],
  ["playedLast7Days", "Started a run, last 7 days"],
  ["runsLast7Days", "Runs, last 7 days"],
  ["runsTotal", "Runs (all time)"],
];

/** Private owner page: shows player counts from /admin/stats. The token stays in this tab only. */
export function AdminStats() {
  const [token, setToken] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (t: string) => {
    if (!t) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/admin/stats`, { headers: { authorization: `Bearer ${t}` }, cache: "no-store" });
      if (res.status === 403) throw new Error("That admin token is wrong.");
      if (res.status === 404) throw new Error("Admin is off: set ADMIN_TOKEN in Vercel and redeploy.");
      if (!res.ok) throw new Error(`The server answered ${res.status}.`);
      setStats((await res.json()) as Stats);
      sessionStorage.setItem(KEY, t);
    } catch (err) {
      setStats(null);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const saved = sessionStorage.getItem(KEY);
    if (saved) {
      setToken(saved);
      void load(saved);
    }
  }, [load]);

  return (
    <main style={{ maxWidth: 520, margin: "48px auto", padding: 24, fontFamily: "system-ui, sans-serif", color: "#2b1d14", background: "#fff8ec", borderRadius: 16 }}>
      <h1 style={{ margin: "0 0 4px" }}>Degen Descent admin</h1>
      <p style={{ margin: "0 0 20px", opacity: 0.75 }}>Counts wallet players only. Guests play in their browser and never reach the database.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load(token.trim());
        }}
        style={{ display: "flex", gap: 8, marginBottom: 20 }}
      >
        <input type="password" placeholder="Admin token" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" style={{ flex: 1, padding: 10, borderRadius: 8, border: "2px solid #2b1d14" }} />
        <button type="submit" disabled={busy || !token.trim()} style={{ padding: "10px 16px", borderRadius: 8, border: "2px solid #2b1d14", background: "#ffc94a", fontWeight: 700 }}>
          {busy ? "Loading…" : stats ? "Refresh" : "Show"}
        </button>
      </form>
      {error && <p style={{ color: "#b3261e" }}>{error}</p>}
      {stats && (
        <>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>
              {ROWS.map(([k, label]) => (
                <tr key={k} style={{ borderBottom: "1px solid #e6d6bd" }}>
                  <td style={{ padding: "8px 0" }}>{label}</td>
                  <td style={{ padding: "8px 0", textAlign: "right", fontWeight: 700, fontSize: 20 }}>{stats[k]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ opacity: 0.6, fontSize: 13 }}>As of {new Date(stats.at).toLocaleString()}</p>
        </>
      )}
    </main>
  );
}
