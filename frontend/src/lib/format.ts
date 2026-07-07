export const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export const ceth = (n: number) =>
  `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} cETH`;

export const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });

export const daysUntil = (iso: string) =>
  Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000);

// Truncate a Daml party id / hash the way ledger explorers do.
export const shortId = (id: string, head = 6, tail = 4) =>
  id.length <= head + tail + 1 ? id : `${id.slice(0, head)}…${id.slice(-tail)}`;
