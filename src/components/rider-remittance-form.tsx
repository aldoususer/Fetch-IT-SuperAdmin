"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useVerifiedRequest } from "./identity-verification";

export function RiderRemittanceForm({ url, outstanding }: { url: string; outstanding: number }) {
  const request = useVerifiedRequest();
  const router = useRouter();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    pending.current = true;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await request(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: data.get("amount"), reference: data.get("reference") }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.message) throw new Error(result?.error || "Couldn’t confirm the remittance. Retry with the same reference.");
      form.reset();
      setMessage(result.message);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof TypeError ? "Couldn’t confirm the remittance. Retry with the same reference." : failure instanceof Error ? failure.message : "Couldn’t record the remittance.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <form onSubmit={save} aria-busy={busy}>
    {outstanding > 0 && <>
      <div className="owner-fields">
        <label>Amount received (₱)<input className="input" name="amount" type="number" min="0.01" max={outstanding} step="0.01" required disabled={busy}/></label>
        <label>Receipt or transfer reference<input className="input" name="reference" maxLength={100} required disabled={busy}/></label>
      </div>
      <p className="muted small">Record a payment after you’ve verified that Fetch-It received it.</p>
      <button className="btn btn-primary" disabled={busy}>{busy ? "Recording…" : "Record remittance"}</button>
    </>}
    {message && <p role="status" className="success-message">{message}</p>}
    {error && <p role="alert" className="error-message">{error}</p>}
  </form>;
}
