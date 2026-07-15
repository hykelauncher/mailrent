"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Rental = {
  id: string;
  fullAddress: string;
  status: string;
  expiresAt: string | null;
  hasCredentialReveal: boolean;
};

export function RentalCard({ rental }: { rental: Rental }) {
  const router = useRouter();
  const [revealed, setRevealed] = useState<{ email: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function renew(provider: "stripe" | "nowpayments") {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/rentals/${rental.id}/renew`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not start renewal.");
      return;
    }
    window.location.href = data.redirectUrl;
  }

  async function revealPassword() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/rentals/${rental.id}/reveal-password`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not reveal password.");
      return;
    }
    setRevealed(data);
    router.refresh();
  }

  async function resetPassword() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/rentals/${rental.id}/reset-password`, { method: "POST" });
    setBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not reset password.");
      return;
    }
    router.refresh();
  }

  const expires = rental.expiresAt ? new Date(rental.expiresAt) : null;

  return (
    <div className="card space-y-3 p-5">
      <div className="flex items-center justify-between">
        <span className="font-mono">{rental.fullAddress}</span>
        <span
          className={`rounded px-2 py-0.5 text-xs ${
            rental.status === "ACTIVE"
              ? "bg-green-900/50 text-green-300"
              : rental.status === "SUSPENDED"
                ? "bg-yellow-900/50 text-yellow-300"
                : "bg-neutral-800 text-neutral-400"
          }`}
        >
          {rental.status}
        </span>
      </div>
      {expires && (
        <p className="text-sm text-[var(--muted)]">
          {rental.status === "ACTIVE" ? "Renews / expires" : "Expired"} {expires.toLocaleDateString()}
        </p>
      )}

      {revealed && (
        <div className="rounded border border-[var(--accent)] bg-black/30 p-3 text-sm">
          <p className="text-[var(--muted)]">Save this now — it won&apos;t be shown again:</p>
          <p className="mt-1 font-mono">{revealed.email}</p>
          <p className="font-mono">{revealed.password}</p>
        </div>
      )}

      {error && <p className="text-sm text-red-400">{error}</p>}

      <div className="flex flex-wrap gap-2 text-sm">
        {rental.hasCredentialReveal && !revealed && (
          <button onClick={revealPassword} disabled={busy} className="rounded border border-[var(--border)] px-3 py-1.5">
            Show password
          </button>
        )}
        <button onClick={resetPassword} disabled={busy} className="rounded border border-[var(--border)] px-3 py-1.5">
          Reset password
        </button>
        <button
          onClick={() => renew("stripe")}
          disabled={busy}
          className="rounded bg-[var(--accent)] px-3 py-1.5 font-medium text-white"
        >
          Renew (card)
        </button>
        <button onClick={() => renew("nowpayments")} disabled={busy} className="rounded border border-[var(--border)] px-3 py-1.5">
          Renew (crypto)
        </button>
      </div>
    </div>
  );
}
