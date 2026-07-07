// Types for the JSON Ledger API v2 client. Kept in one place so the rest of the
// BFF never touches raw ledger JSON.

/** A typed ledger/transport error the route layer maps to an HTTP status. */
export class LedgerError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public detail?: unknown,
  ) {
    super(message);
    this.name = "LedgerError";
  }
}

/** A normalized active contract (from the ACS query). */
export interface ActiveContract {
  templateId: string; // "<packageId>:AegisFlow.<Module>:<Entity>"
  contractId: string;
  payload: any; // createArgument
  createdEventBlob: string; // for disclosure (empty unless requested)
  signatories: string[];
  observers: string[];
}

/** A contract disclosed to authorize a choice the acting party can't otherwise see. */
export interface DisclosedContract {
  templateId?: string;
  contractId?: string;
  createdEventBlob: string; // required, non-empty
}

/** A ledger command — create or exercise. */
export type Command =
  | { CreateCommand: { templateId: string; createArguments: unknown } }
  | { ExerciseCommand: { templateId: string; contractId: string; choice: string; choiceArgument: unknown } };
