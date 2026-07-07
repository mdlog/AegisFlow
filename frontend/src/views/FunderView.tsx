import { useState } from "react";
import type { FactoringOffer } from "../types";
import { discountRate } from "../types";
import { ceth, pct, shortDate, daysUntil, usd } from "../lib/format";
import {
  ME, listOffersFor, sealedOfferCount, portfolioFor, listInvoicesFor, invoiceById,
} from "../data/mockLedger";
import { Icon, PartyChip, Stat } from "../components/ui";
import { SettlementModal } from "../components/SettlementModal";

export function FunderView() {
  const me = ME.funder;
  const offers = listOffersFor(me);
  const sealed = sealedOfferCount(me);
  const pf = portfolioFor(me);
  const owned = listInvoicesFor("funder", me);
  const [settling, setSettling] = useState<FactoringOffer | null>(null);

  const expectedYield = owned
    .filter((i) => i.status === "funded")
    .reduce((s, i) => s + i.faceAmount, 0);

  return (
    <div className="view rise">
      <header className="view-head">
        <div>
          <div className="eyebrow">Funder Console · Holder</div>
          <h1>Private order book</h1>
        </div>
        <PartyChip party={me} />
      </header>

      <section className="stat-grid">
        <Stat label="cETH available" accent="copper" value={ceth(pf.cethAvailable)} sub="ready to deploy" />
        <Stat label="cETH committed" value={ceth(pf.cethLocked)} sub="in escrow" />
        <Stat label="Invoices held" accent="teal" value={owned.filter((i) => i.status === "funded").length}
          sub={`${usd(expectedYield)} face at maturity`} />
        <Stat label="Offers visible" value={offers.length}
          sub={<span className="sealed-note"><Icon name="lock" size={12} /> {sealed} sealed (not disclosed to you)</span>} />
      </section>

      <section className="panel section">
        <div className="section-head">
          <div>
            <div className="eyebrow">Disclosed to you · need-to-know</div>
            <h3>Financing offers</h3>
          </div>
          <span className="hint mono">Only offers a supplier invited you to are visible</span>
        </div>

        {offers.length === 0 ? (
          <div className="empty">No open offers disclosed to your desk right now.</div>
        ) : (
          <div className="offer-grid">
            {offers.map((o) => {
              const inv = invoiceById(o.invoiceId);
              const d = daysUntil(o.expiresAt);
              const canFund = pf.cethAvailable >= o.askAmount;
              return (
                <article key={o.id} className="offer-card">
                  <div className="row between">
                    <span className="mono deal-id">{o.id}</span>
                    <span className={`badge ${d <= 2 ? "expired" : "offered"}`}>
                      <Icon name="clock" size={12} /> {d}d left
                    </span>
                  </div>
                  <div className="offer-face num">{usd(o.faceAmount)}</div>
                  <div className="offer-debtor dim mono">{inv?.debtorRef} · due {shortDate(inv?.dueDate ?? o.expiresAt)}</div>

                  <div className="offer-terms">
                    <div>
                      <div className="eyebrow">Pay now</div>
                      <div className="num copper">{ceth(o.askAmount)}</div>
                    </div>
                    <div>
                      <div className="eyebrow">Discount</div>
                      <div className="num">{pct(discountRate(o))}</div>
                    </div>
                    <div>
                      <div className="eyebrow">Gross yield</div>
                      <div className="num teal">{pct(o.faceAmount / o.askAmount - 1)}</div>
                    </div>
                  </div>

                  <button className="btn btn-copper offer-fund" disabled={!canFund} onClick={() => setSettling(o)}>
                    <Icon name="bolt" size={16} />
                    {canFund ? "Fund with cETH" : "Insufficient cETH"}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {settling && <SettlementModal offer={settling} onClose={() => setSettling(null)} />}
    </div>
  );
}
