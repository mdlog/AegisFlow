import { useEffect } from "react";
import type { FactoringOffer } from "../types";
import { discountRate } from "../types";
import { useSettlementTx } from "../hooks";
import { ceth, pct, usd } from "../lib/format";
import { fundOffer, invoiceById, ME } from "../data/mockLedger";
import { Icon } from "./ui";

const PHASE_TEXT: Record<string, string> = {
  idle: "Review the atomic settlement",
  pending: "Awaiting your signature in the wallet…",
  signed: "Signature received — committing to ledger…",
  executed: "Settled atomically — delivery and payment in one transaction",
  failed: "Settlement failed — no assets moved",
};

export function SettlementModal({ offer, onClose }: { offer: FactoringOffer; onClose: () => void }) {
  const { phase, run, reset } = useSettlementTx();
  const inv = invoiceById(offer.invoiceId);

  useEffect(() => {
    if (phase === "executed") {
      const t = setTimeout(() => { fundOffer(offer.id, ME.funder); }, 900);
      return () => clearTimeout(t);
    }
  }, [phase, offer.id]);

  const active = phase !== "idle";
  const done = phase === "executed";

  return (
    <div className="modal-scrim" onClick={done ? onClose : undefined}>
      <div className={`modal panel ${done ? "sealed" : ""}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="eyebrow">Atomic Delivery-versus-Payment</div>
          <h2>Settle {offer.id}</h2>
          <p className="dim">
            One indivisible transaction. Either both legs commit, or neither does — there is no
            counterparty risk.
          </p>
        </div>

        <div className={`dvp ${active ? "run" : ""} ${done ? "done" : ""}`}>
          <div className="leg leg-invoice">
            <div className="eyebrow">Delivery</div>
            <div className="leg-title">{offer.invoiceId}</div>
            <div className="leg-sub mono">{inv?.debtorRef}</div>
            <div className="leg-face num">{usd(offer.faceAmount)}</div>
            <div className="leg-to mono">→ {ME.funder.label}</div>
          </div>

          <div className="dvp-core">
            <div className="dvp-lock">
              <Icon name={done ? "lock" : "swap"} size={22} />
            </div>
            <div className="dvp-line" />
          </div>

          <div className="leg leg-ceth">
            <div className="eyebrow">Payment</div>
            <div className="leg-title copper">{ceth(offer.askAmount)}</div>
            <div className="leg-sub mono">cETH · CIP-0056</div>
            <div className="leg-face num copper">{pct(discountRate(offer))} discount</div>
            <div className="leg-to mono">→ {offer.supplier.label}</div>
          </div>
        </div>

        <div className={`phase-bar ${phase}`}>
          <div className="phase-track">
            {["pending", "signed", "executed"].map((p, i) => (
              <div key={p} className={`phase-step ${stepState(phase, p)}`}>
                <span className="ps-dot">{stepState(phase, p) === "done" ? <Icon name="check" size={12} /> : i + 1}</span>
                <span className="ps-label mono">{p}</span>
              </div>
            ))}
          </div>
          <div className="phase-text">{PHASE_TEXT[phase]}</div>
        </div>

        <div className="modal-actions">
          {!active && (
            <>
              <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
              <button className="btn btn-copper" onClick={() => run(`Settle ${offer.id}`)}>
                <Icon name="bolt" size={16} /> Sign &amp; Settle with cETH
              </button>
            </>
          )}
          {active && !done && <div className="settling mono">Do not close — settlement in progress</div>}
          {done && (
            <button className="btn btn-primary" onClick={() => { reset(); onClose(); }}>
              <Icon name="check" size={16} /> Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function stepState(phase: string, step: string) {
  const order = ["pending", "signed", "executed"];
  const pi = order.indexOf(phase);
  const si = order.indexOf(step);
  if (phase === "idle") return "todo";
  if (si < pi) return "done";
  if (si === pi) return phase === "executed" ? "done" : "active";
  return "todo";
}
