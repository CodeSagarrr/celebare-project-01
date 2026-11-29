"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/src/components/ui/dialog";
import { Button } from "@/src/components/ui/button";

const cases = ["success", "fake-sender", "duplicate", "late", "wrong-amount", "wrong-receiver"] as const;
type DemoCase = (typeof cases)[number];
type Result = { case: DemoCase; photographerId: string; photographerName: string; orderId: string; paymentId: string; orderStatus: string | null; paymentStatus: string | null; paymentReason: string | null; previousPaymentStatus: string | null };

export function DemoSimulator({ photographers }: { photographers: Array<{ id: string; name: string }> }) {
  const [photographerId, setPhotographerId] = useState(photographers[0]?.id ?? "");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<DemoCase | null>(null);
  const [resultOpen, setResultOpen] = useState(false);

  async function run(demoCase: DemoCase) {
    setBusy(demoCase);
    setError("");
    try {
      const response = await fetch("/api/dev/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ photographerId, case: demoCase }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Simulation failed");
      setResult(data as Result);
      setResultOpen(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Simulation failed");
    } finally {
      setBusy(null);
    }
  }

  return <section className="card stack">
    <label>Photographer<select value={photographerId} onChange={(event) => setPhotographerId(event.target.value)}>
      {photographers.map((photographer) => <option key={photographer.id} value={photographer.id}>{photographer.name}</option>)}
    </select></label>
    <div className="simulator-cases">{cases.map((demoCase) => <button className="button secondary" key={demoCase} disabled={!photographerId || busy !== null} onClick={() => void run(demoCase)}>
      {busy === demoCase ? "Running…" : demoCase.replaceAll("-", " ")}
    </button>)}</div>
    {error && <p role="alert">{error}</p>}
    <Dialog open={resultOpen} onOpenChange={setResultOpen}>
      {result && <DialogContent>
        <DialogHeader>
          <DialogTitle>Demo result: {result.case.replaceAll("-", " ")}</DialogTitle>
          <DialogDescription>{result.photographerName} ({result.photographerId})</DialogDescription>
        </DialogHeader>
        <p><strong>Payment status:</strong> {result.paymentStatus ?? "Not recorded"}</p>
        {result.paymentReason && <p><strong>Reason:</strong> {result.paymentReason}</p>}
        <p><strong>Order status:</strong> {result.orderStatus ?? "Not found"}</p>
        <p><strong>Order:</strong> {result.orderId}</p>
        {result.previousPaymentStatus && <p><strong>Original payment:</strong> {result.previousPaymentStatus}</p>}
        {result.paymentStatus === "MATCHED" && <p role="status">Payment confirmed. The order photos can now be unlocked.</p>}
        <Button onClick={() => setResultOpen(false)}>Close</Button>
      </DialogContent>}
    </Dialog>
  </section>;
}
