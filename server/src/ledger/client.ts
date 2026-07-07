// Thin client over the Canton JSON Ledger API v2 (see ledger/JSON-API-NOTES.md
// for the confirmed wire shapes). Everything the BFF does on the ledger goes
// through these four functions.
import { config } from "../config.js";
import { authHeaders } from "../auth/tokens.js";
import { LedgerError, type ActiveContract, type Command, type DisclosedContract } from "./types.js";

const base = config.jsonApiUrl;

async function req<T>(
  method: "GET" | "POST",
  path: string,
  body: unknown,
  headers: Record<string, string>,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    throw new LedgerError(502, "ledger-unreachable", `ledger unreachable at ${base}`, e);
  }
  const text = await res.text();
  if (!res.ok) {
    let code = "ledger-error";
    let cause = text;
    try {
      const j = JSON.parse(text);
      code = j.code ?? code;
      cause = j.cause ?? text;
    } catch {
      /* non-JSON error body */
    }
    throw new LedgerError(res.status, code, cause);
  }
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Current ledger end offset — required for an ACS query. */
export async function getLedgerEnd(): Promise<number> {
  const r = await req<{ offset: number }>("GET", "/v2/state/ledger-end", undefined, authHeaders([]));
  return r.offset;
}

const wildcard = () => ({
  identifierFilter: { WildcardFilter: { value: { includeCreatedEventBlob: true } } },
});

/**
 * Query the active contract set. With `party`, the result is exactly what that
 * party may see (ledger-enforced selective disclosure). Without, it is an
 * admin-wide read across all parties.
 */
export async function queryAcs(opts: { party?: string } = {}): Promise<ActiveContract[]> {
  const offset = await getLedgerEnd();
  const filters = { cumulative: [wildcard()] };
  const filter = opts.party
    ? { filtersByParty: { [opts.party]: filters } }
    : { filtersForAnyParty: filters };
  const entries = await req<any[]>(
    "POST",
    "/v2/state/active-contracts",
    { filter, verbose: true, activeAtOffset: offset },
    authHeaders(opts.party ? [opts.party] : []),
  );
  return entries
    .map((e) => e?.contractEntry?.JsActiveContract?.createdEvent)
    .filter(Boolean)
    .map((ev: any) => ({
      templateId: ev.templateId,
      contractId: ev.contractId,
      payload: ev.createArgument,
      createdEventBlob: ev.createdEventBlob ?? "",
      signatories: ev.signatories ?? [],
      observers: ev.observers ?? [],
    }));
}

/** Submit commands and wait for the resulting transaction. */
export async function submitAndWait(opts: {
  commands: Command[];
  actAs: string[];
  readAs?: string[];
  disclosed?: DisclosedContract[];
  commandId?: string;
}): Promise<any> {
  const body = {
    commands: {
      commandId: opts.commandId ?? `aegis-${crypto.randomUUID()}`,
      userId: config.appId,
      actAs: opts.actAs,
      readAs: opts.readAs ?? [],
      commands: opts.commands,
      disclosedContracts: opts.disclosed ?? [],
    },
  };
  return req<any>(
    "POST",
    "/v2/commands/submit-and-wait-for-transaction",
    body,
    authHeaders(opts.actAs, opts.readAs),
  );
}
