import { useState } from "react";
import type { Role } from "./types";
import { useLedger, useWallet } from "./hooks";
import { Icon, Logo } from "./components/ui";
import { SupplierView } from "./views/SupplierView";
import { FunderView } from "./views/FunderView";
import { AuditorView } from "./views/AuditorView";
import { listSettlements } from "./data/mockLedger";

const ROLES: { key: Role; label: string; blurb: string }[] = [
  { key: "supplier", label: "Supplier", blurb: "Issuer" },
  { key: "funder", label: "Funder", blurb: "Holder" },
  { key: "auditor", label: "Auditor", blurb: "Observer" },
];

export function App() {
  useLedger();
  const [role, setRole] = useState<Role>("supplier");
  const { account, connecting, connect } = useWallet();

  return (
    <div className="app">
      <header className="topbar">
        <Logo />

        <nav className="role-switch" role="tablist" aria-label="Role">
          {ROLES.map((r) => (
            <button
              key={r.key}
              className={`role-tab ${role === r.key ? "active" : ""}`}
              onClick={() => setRole(r.key)}
              role="tab"
              aria-selected={role === r.key}
            >
              <span className="rt-label">{r.label}</span>
              <span className="rt-blurb mono">{r.blurb}</span>
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          <span className="net-pill" title="Local Canton participant (Splice LocalNet / DPM sandbox)">
            <span className="net-dot" />
            Canton · LocalNet
          </span>
          {account ? (
            <span className="wallet-chip" title={account.party}>
              <Icon name="wallet" size={15} />
              <span className="mono">{account.label}</span>
            </span>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={connect} disabled={connecting}>
              <Icon name="wallet" size={15} />
              {connecting ? "Connecting…" : "Connect Wallet"}
            </button>
          )}
        </div>
      </header>

      <main className="stage" key={role}>
        {role === "supplier" && <SupplierView />}
        {role === "funder" && <FunderView />}
        {role === "auditor" && <AuditorView />}
      </main>

      <footer className="statusbar mono">
        <span>CIP-0056 cETH · CIP-0103 wallet · Daml 3.5.2</span>
        <span className="grow" />
        <span>{listSettlements().length} settlements on ledger</span>
        <span className="sep">·</span>
        <span>DvP: atomic</span>
      </footer>
    </div>
  );
}
