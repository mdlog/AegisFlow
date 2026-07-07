import { useState } from "react";
import type { Invoice, Party } from "../types";
import { ceth, shortDate, usd } from "../lib/format";
import {
  ME, BUYERS, FUNDERS, listInvoicesFor, listSettlements,
  createInvoice, verifyInvoice, offerInvoice,
} from "../data/mockLedger";
import { Icon, PartyChip, Stat, StatusBadge } from "../components/ui";

const BUYER_LIST = [BUYERS.aero, BUYERS.hansa];
const FUNDER_LIST = [FUNDERS.blackpine, FUNDERS.kestrel, FUNDERS.aurora];

export function SupplierView() {
  const me = ME.supplier;
  const invoices = listInvoicesFor("supplier", me);
  const settlements = listSettlements().filter((s) => s.supplier.id === me.id);
  const [offering, setOffering] = useState<Invoice | null>(null);

  const cethRealized = settlements.reduce((s, x) => s + x.askAmount, 0);
  const outstanding = invoices
    .filter((i) => ["draft", "verified", "offered"].includes(i.status))
    .reduce((s, i) => s + i.faceAmount, 0);

  return (
    <div className="view rise">
      <header className="view-head">
        <div>
          <div className="eyebrow">Issuer Dashboard · Supplier</div>
          <h1>Receivables desk</h1>
        </div>
        <PartyChip party={me} />
      </header>

      <section className="stat-grid">
        <Stat label="cETH realized" accent="copper" value={ceth(cethRealized)} sub={`${settlements.length} invoices factored`} />
        <Stat label="Outstanding face" accent="teal" value={usd(outstanding)} sub="not yet funded" />
        <Stat label="Active invoices" value={invoices.filter((i) => i.status !== "funded" && i.status !== "expired").length} sub="in pipeline" />
      </section>

      <div className="cols">
        <NewInvoice />

        <section className="panel section grow">
          <div className="section-head">
            <h3>Invoice ledger</h3>
            <span className="hint mono">create → verify → offer → funded</span>
          </div>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr><th>Invoice</th><th>Debtor</th><th className="r">Face</th><th>Due</th><th>Status</th><th className="r">Action</th></tr>
              </thead>
              <tbody>
                {invoices.map((i) => (
                  <tr key={i.id}>
                    <td className="mono strong">{i.id}</td>
                    <td className="mono dim">{i.debtorRef}</td>
                    <td className="r num">{usd(i.faceAmount)}</td>
                    <td className="mono dim">{shortDate(i.dueDate)}</td>
                    <td><StatusBadge status={i.status} /></td>
                    <td className="r">
                      {i.status === "draft" && (
                        <button className="btn btn-sm" onClick={() => verifyInvoice(i.id)}>
                          <Icon name="check" size={14} /> Verify
                        </button>
                      )}
                      {i.status === "verified" && (
                        <button className="btn btn-sm btn-primary" onClick={() => setOffering(i)}>
                          <Icon name="arrow" size={14} /> Offer
                        </button>
                      )}
                      {i.status === "offered" && <span className="mono dim">awaiting funder</span>}
                      {i.status === "funded" && <span className="mono" style={{ color: "var(--emerald)" }}>settled</span>}
                      {i.status === "expired" && <span className="mono dim">lapsed</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {offering && <OfferModal invoice={offering} funders={FUNDER_LIST} onClose={() => setOffering(null)} />}
    </div>
  );
}

function NewInvoice() {
  const [debtorRef, setDebtorRef] = useState("PO-CA-88301");
  const [buyer, setBuyer] = useState<Party>(BUYERS.aero);
  const [face, setFace] = useState(50000);
  const [days, setDays] = useState(90);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    createInvoice({ debtorRef, buyer, faceAmount: face, dueDate: new Date(Date.now() + days * 86400000).toISOString() });
    setDebtorRef("PO-CA-" + (88302 + Math.floor(face % 97)));
  };

  return (
    <form className="panel section new-invoice" onSubmit={submit}>
      <div className="section-head"><h3>New invoice</h3></div>
      <label className="field">
        <span className="eyebrow">Debtor reference</span>
        <input className="inp mono" value={debtorRef} onChange={(e) => setDebtorRef(e.target.value)} />
      </label>
      <label className="field">
        <span className="eyebrow">Buyer / debtor</span>
        <select className="inp" value={buyer.id} onChange={(e) => setBuyer(BUYER_LIST.find((b) => b.id === e.target.value)!)}>
          {BUYER_LIST.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
        </select>
      </label>
      <div className="field-row">
        <label className="field">
          <span className="eyebrow">Face amount (USD)</span>
          <input className="inp num" type="number" min={1000} step={500} value={face} onChange={(e) => setFace(+e.target.value)} />
        </label>
        <label className="field">
          <span className="eyebrow">Terms (days)</span>
          <input className="inp num" type="number" min={7} step={1} value={days} onChange={(e) => setDays(+e.target.value)} />
        </label>
      </div>
      <button className="btn btn-primary" type="submit"><Icon name="plus" size={16} /> Create invoice</button>
      <p className="finehint dim">Creates a draft; the buyer co-signs to mint an on-ledger VerifiedInvoice.</p>
    </form>
  );
}

function OfferModal({ invoice, funders, onClose }: { invoice: Invoice; funders: Party[]; onClose: () => void }) {
  const [ask, setAsk] = useState(Math.round(invoice.faceAmount * 0.96));
  const [invited, setInvited] = useState<string[]>([funders[0].id]);
  const [days, setDays] = useState(3);
  const toggle = (id: string) => setInvited((s) => s.includes(id) ? s.filter((x) => x !== id) : [...s, id]);

  const submit = () => {
    offerInvoice({
      invoiceId: invoice.id,
      invitedFunders: funders.filter((f) => invited.includes(f.id)),
      askAmount: ask, expiresDays: days,
    });
    onClose();
  };

  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal panel narrow" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="eyebrow">Selective disclosure</div>
          <h2>Offer {invoice.id}</h2>
          <p className="dim">Only the funders you invite can see this offer, its price, and your discount.</p>
        </div>
        <label className="field">
          <span className="eyebrow">Ask price (cETH) · face {usd(invoice.faceAmount)}</span>
          <input className="inp num" type="number" value={ask} step={100} onChange={(e) => setAsk(+e.target.value)} />
        </label>
        <div className="field">
          <span className="eyebrow">Invite funders (need-to-know)</span>
          <div className="chk-list">
            {funders.map((f) => (
              <button key={f.id} type="button" className={`chk ${invited.includes(f.id) ? "on" : ""}`} onClick={() => toggle(f.id)}>
                <span className="chk-box">{invited.includes(f.id) && <Icon name="check" size={12} />}</span>
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <label className="field">
          <span className="eyebrow">Offer window (days)</span>
          <input className="inp num" type="number" value={days} min={1} onChange={(e) => setDays(+e.target.value)} />
        </label>
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={invited.length === 0}>
            Publish to {invited.length} funder{invited.length === 1 ? "" : "s"} · {ceth(ask)}
          </button>
        </div>
      </div>
    </div>
  );
}
