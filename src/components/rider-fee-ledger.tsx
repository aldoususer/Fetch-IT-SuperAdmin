import Link from "next/link";
import { RecordAction } from "./record-action";
import { RiderRemittanceForm } from "./rider-remittance-form";
import type { RiderCashActivityData } from "@/lib/rider-cash-fees";
import type { RiderFeeTestActivity } from "@/lib/rider-fee-xendit-ledger";

const pesos = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
const time = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });

export function RiderFeeLedger({ id, name, fees, page, test }: { id: string; name: string; fees: RiderCashActivityData; page: number; test: RiderFeeTestActivity }) {
  const url = "/api/rider-fees?riderId=" + encodeURIComponent(id);
  const historyPage = (value: number) => `/dashboard/riders/${encodeURIComponent(id)}?remittancePage=${value}#rider-fees`;
  return <section className="card conversation" style={{ marginBottom: 20 }} aria-labelledby="rider-fees">
    <h2 id="rider-fees">Fetch-It booking fees</h2>
    <dl className="change-list">
      <div><dt>Fees accrued</dt><dd>{pesos.format(fees.bookingFees)}</dd></div>
      <div><dt>Already remitted</dt><dd>{pesos.format(fees.remitted)}</dd></div>
      <div><dt>Outstanding balance</dt><dd><strong>{pesos.format(fees.outstanding)}</strong></dd></div>
      {fees.credit > 0 && <div><dt>Credit balance</dt><dd>{pesos.format(fees.credit)}</dd></div>}
    </dl>
    {fees.faresNeedingReview > 0 && <p className="warning-message">{fees.faresNeedingReview} cash booking(s) need payment or fare review before their fees can be included.</p>}
    <RiderRemittanceForm url={url} outstanding={fees.outstanding}/>
    {(test.pendingCents !== null || test.latestPayment) && <section className="card conversation" aria-labelledby="test-rider-fees">
      <h3 id="test-rider-fees">Xendit Test Mode</h3>
      <p className="muted small">Test payments update the test balance only. No money moves.</p>
      <dl className="change-list">
        <div><dt>Test payments</dt><dd>{pesos.format(test.paidCents / 100)}</dd></div>
        <div><dt>Test balance due</dt><dd>{pesos.format(test.outstandingCents / 100)}</dd></div>
      </dl>
      {test.pendingCents !== null && <p className="muted small">Pending test checkout {pesos.format(test.pendingCents / 100)}</p>}
      {test.latestPayment && <p className="muted small">Latest Xendit test reference {test.latestPayment.reference}</p>}
    </section>}
    <details open={page > 1 || undefined}>
      <summary>Remittance history</summary>
      {fees.history.length === 0 ? <p className="muted small">No remittances recorded.</p> : <>
        <p className="muted small">Philippine time</p>
        {fees.history.map(entry => <article key={entry.id} className="card conversation">
          <strong>{pesos.format(entry.amount)} · {entry.reversalOf ? "Reversal of " + entry.reversalOf : entry.reference}</strong>
          <time className="muted" dateTime={entry.createdAt}>{time.format(new Date(entry.createdAt))}</time>
          {entry.reason && <p>{entry.reason}</p>}
          {entry.reversed && <p className="muted">Reversed</p>}
          {entry.amount > 0 && !entry.reversed && <RecordAction url={url + "&entry=" + encodeURIComponent(entry.id)} action="reverse"
            label="Reverse entry" title="Reverse this remittance?" target={name}
            effect="This adds a correcting entry to the ledger. The original stays in the history."
            details={[{ label: "Reference", value: entry.reference ?? "" }, { label: "Amount", value: pesos.format(entry.amount) }]}
            reasonHelp="Explain why the recorded payment needs to be reversed." success="Reversal recorded."/>}
        </article>)}
      </>}
      {(page > 1 || fees.hasMoreHistory) && <nav className="pagination" aria-label="Remittance history pages">
        <span>Page {page}</span>
        {page > 1 && <Link className="btn" href={historyPage(page - 1)}>Previous</Link>}
        {fees.hasMoreHistory && page < 10000 && <Link className="btn" href={historyPage(page + 1)}>Next</Link>}
      </nav>}
    </details>
  </section>;
}
