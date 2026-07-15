"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function CheckoutForm({ domainId, planId, domainName }: { domainId: string; planId: string; domainName: string }) {
  const router = useRouter();
  const [localPart, setLocalPart] = useState("");
  const [provider, setProvider] = useState<"stripe" | "nowpayments">("stripe");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await fetch("/api/rentals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domainId, planId, localPart, provider }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      setError(data.error ?? "Something went wrong.");
      return;
    }
    window.location.href = data.redirectUrl;
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-4 p-6">
      <div>
        <label className="mb-1 block text-sm text-[var(--muted)]">Choose your address</label>
        <div className="flex items-center overflow-hidden rounded border border-[var(--border)]">
          <input
            required
            pattern="[a-z0-9][a-z0-9._-]{1,62}"
            value={localPart}
            onChange={(e) => setLocalPart(e.target.value.toLowerCase())}
            placeholder="yourname"
            className="w-full bg-transparent px-3 py-2 outline-none"
          />
          <span className="whitespace-nowrap bg-black/30 px-3 py-2 text-[var(--muted)]">@{domainName}</span>
        </div>
      </div>

      <div>
        <label className="mb-1 block text-sm text-[var(--muted)]">Payment method</label>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setProvider("stripe")}
            className={`flex-1 rounded border px-3 py-2 text-sm ${provider === "stripe" ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)]"}`}
          >
            Card (Stripe)
          </button>
          <button
            type="button"
            onClick={() => setProvider("nowpayments")}
            className={`flex-1 rounded border px-3 py-2 text-sm ${provider === "nowpayments" ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)]"}`}
          >
            Crypto
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}

      <button
        type="submit"
        disabled={loading}
        className="w-full rounded bg-[var(--accent)] py-2 font-medium text-white hover:opacity-90 disabled:opacity-50"
      >
        {loading ? "Redirecting..." : "Continue to payment"}
      </button>
    </form>
  );
}
