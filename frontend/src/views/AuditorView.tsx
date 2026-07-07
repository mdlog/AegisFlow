import { shortDate, usd } from "../lib/format";
import { ME, listInvoicesFor, listSettlements } from "../data/mockLedger";
import { Icon, PartyChip, Stat, StatusBadge } from "../components/ui";

export function AuditorView() {
  const me = ME.auditor;
  const invoices = listInvoicesFor("auditor", me);
  const settlements = listSettlements();
  const faceVerified = invoices.reduce((s, i) => s + i.faceAmount, 0);

  return (
    <div className="view rise">
      <header className="view-head">
        <div>
          <div className="eyebrow">Observer Portal · read-only</div>
          <h1>Audit &amp; provenance</h1>
        </div>
        <PartyChip party={me} />
      </header>

      <section className="stat-grid">
        <Stat label="Verified invoices" accent="teal" value={invoices.length} sub="on-ledger, immutable" />
        <Stat label="Face value in scope" value={usd(faceVerified)} sub="across suppliers" />
        <Stat label="Settlements observed" accent="emerald" value={settlements.length} sub="atomic DvP" />
      </section>

      <section className="panel section">
        <div className="section-head">
          <div>
            <div className="eyebrow">Chain of custody</div>
            <h3>Settlement provenance</h3>
          </div>
          <span className="hint mono"><Icon name="eye" size={13} /> transfers visible · commercial terms sealed</span>
        </div>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr><th>Transaction</th><th>Invoice</th><th>From (supplier)</th><th>To (funder)</th><th className="r">Consideration</th><th>Settled</th></tr>
            </thead>
            <tbody>
              {settlements.map((s) => (
                <tr key={s.id}>
                  <td className="mono strong">{s.txId}</td>
                  <td className="mono">{s.invoiceId}</td>
                  <td>{s.supplier.label}</td>
                  <td>{s.funder.label}</td>
                  <td className="r"><span className="redacted">000,000 cETH</span></td>
                  <td className="mono dim">{shortDate(s.settledAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel section">
        <div className="section-head"><h3>Verified receivables register</h3></div>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr><th>Invoice</th><th>Supplier</th><th>Buyer</th><th>Current holder</th><th>Status</th></tr>
            </thead>
            <tbody>
              {invoices.map((i) => (
                <tr key={i.id}>
                  <td className="mono strong">{i.id}</td>
                  <td>{i.supplier.label}</td>
                  <td>{i.buyer.label}</td>
                  <td><PartyChip party={i.owner} /></td>
                  <td><StatusBadge status={i.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
