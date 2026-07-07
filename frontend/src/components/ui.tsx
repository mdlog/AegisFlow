import type { InvoiceStatus, Party } from "../types";
import { shortId } from "../lib/format";

// ---- brand ---------------------------------------------------------------
export function Logo({ size = 26 }: { size?: number }) {
  return (
    <div className="logo">
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
        <path d="M16 2 4 7v8.5C4 22.4 9 26.6 16 30c7-3.4 12-7.6 12-14.5V7z"
          fill="url(#g)" stroke="var(--teal)" strokeWidth="1.6" />
        <path d="M16 9.5v11M10.5 15h11" stroke="var(--copper)" strokeWidth="2.2" strokeLinecap="round" />
        <defs>
          <linearGradient id="g" x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
            <stop stopColor="#0e1826" /><stop offset="1" stopColor="#0a1119" />
          </linearGradient>
        </defs>
      </svg>
      <div className="wordmark">
        <span className="w-name">AegisFlow</span>
        <span className="w-sub">Private RWA Factoring</span>
      </div>
    </div>
  );
}

// ---- icons ---------------------------------------------------------------
const paths: Record<string, React.ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M4 12.5 9.5 18 20 6.5" />,
  wallet: <><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M16 12h3" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  eye: <><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z" /><circle cx="12" cy="12" r="2.5" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  swap: <><path d="M4 8h13l-3-3M20 16H7l3 3" /></>,
  shield: <path d="M12 3 5 6v5c0 4.5 3 7 7 8.5 4-1.5 7-4 7-8.5V6z" />,
  bolt: <path d="M13 3 5 13h5l-1 8 8-11h-5z" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 8v4.5l3 2" /></>,
};
export function Icon({ name, size = 16 }: { name: keyof typeof paths | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {paths[name] ?? null}
    </svg>
  );
}

// ---- status badge --------------------------------------------------------
const statusLabel: Record<InvoiceStatus, string> = {
  draft: "Draft", verified: "Verified", offered: "Offered", funded: "Funded", expired: "Expired",
};
export function StatusBadge({ status }: { status: InvoiceStatus }) {
  return (
    <span className={`badge ${status}`}>
      <span className="dot" />
      {statusLabel[status]}
    </span>
  );
}

// ---- party chip ----------------------------------------------------------
export function PartyChip({ party, muted }: { party: Party; muted?: boolean }) {
  return (
    <span className="party" title={party.id}>
      <span className={muted ? "muted" : ""}>{party.label}</span>
      <span className="mono party-id">{shortId(party.id)}</span>
    </span>
  );
}

// ---- stat tile -----------------------------------------------------------
export function Stat({ label, value, sub, accent }: {
  label: string; value: React.ReactNode; sub?: React.ReactNode; accent?: "teal" | "copper" | "emerald";
}) {
  return (
    <div className={`stat ${accent ?? ""}`}>
      <div className="eyebrow">{label}</div>
      <div className="stat-value num">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}
