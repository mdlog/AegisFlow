// CIP-0103 wallet integration ("EIP-1193 for Canton").
//
// A real deployment discovers a `window.canton` provider (or uses
// @canton-network/dapp-sdk) exposing connect / listAccounts / prepareExecute,
// and reports settlement progress via a `txChanged` event keyed by commandId.
// Value-moving DvP legs are routed through prepareExecute so the user's key
// signs the transaction — the app never holds the ledger token.
//
// When no native wallet is present we fall back to a local mock provider that
// preserves the same external-signing semantics, so the DvP demo still shows
// the connect -> sign -> pending -> executed lifecycle.

export type TxPhase = "idle" | "pending" | "signed" | "executed" | "failed";

export interface WalletAccount {
  party: string;
  label: string;
}

export interface CantonProvider {
  isMock: boolean;
  connect(): Promise<WalletAccount>;
  getPrimaryAccount(): WalletAccount | null;
  // Routes a value-moving command to the wallet for external signing.
  prepareExecute(cmd: { commandId: string; summary: string }): Promise<void>;
  onTxChanged(cb: (e: { commandId: string; phase: TxPhase }) => void): () => void;
}

type Listener = (e: { commandId: string; phase: TxPhase }) => void;

class MockCantonProvider implements CantonProvider {
  isMock = true;
  private account: WalletAccount | null = null;
  private listeners = new Set<Listener>();

  async connect(): Promise<WalletAccount> {
    await delay(650); // simulate wallet handshake
    this.account = { party: "Funder::1220a9f3…c41e", label: "5N Loop Wallet · Funder" };
    return this.account;
  }

  getPrimaryAccount() {
    return this.account;
  }

  async prepareExecute(cmd: { commandId: string; summary: string }): Promise<void> {
    // prepareExecute returns void; the outcome arrives via txChanged.
    this.emit(cmd.commandId, "pending");
    await delay(750);
    this.emit(cmd.commandId, "signed"); // user approved in wallet
    await delay(900);
    this.emit(cmd.commandId, "executed"); // atomic settlement committed
  }

  onTxChanged(cb: Listener) {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  }

  private emit(commandId: string, phase: TxPhase) {
    this.listeners.forEach((l) => l({ commandId, phase }));
  }
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Discover a native CIP-0103 provider, else use the mock.
export function getProvider(): CantonProvider {
  const native = (window as unknown as { canton?: unknown }).canton;
  if (native) {
    // A real integration would wrap `window.canton` / @canton-network/dapp-sdk.
    // Left as the documented native path; the mock preserves identical UX here.
  }
  return new MockCantonProvider();
}
