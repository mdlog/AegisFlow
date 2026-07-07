import { useEffect, useReducer, useState } from "react";
import { subscribe } from "./data/mockLedger";
import { getProvider, type TxPhase, type WalletAccount } from "./lib/wallet";

// Re-render whenever the ledger store emits.
export function useLedger() {
  const [, force] = useReducer((x) => x + 1, 0);
  useEffect(() => subscribe(force), []);
}

const provider = getProvider();

export function useWallet() {
  const [account, setAccount] = useState<WalletAccount | null>(provider.getPrimaryAccount());
  const [connecting, setConnecting] = useState(false);

  const connect = async () => {
    setConnecting(true);
    try {
      setAccount(await provider.connect());
    } finally {
      setConnecting(false);
    }
  };

  return { account, connecting, connect, provider };
}

// Drives a value-moving command through the wallet and tracks its phase.
export function useSettlementTx() {
  const [phase, setPhase] = useState<TxPhase>("idle");
  const [commandId, setCommandId] = useState<string | null>(null);

  useEffect(() => {
    return provider.onTxChanged((e) => {
      if (e.commandId === commandId) setPhase(e.phase);
    });
  }, [commandId]);

  const run = async (summary: string) => {
    const id = `cmd-${summary.length}-${Date.now().toString(36)}`;
    setCommandId(id);
    setPhase("pending");
    await provider.prepareExecute({ commandId: id, summary });
  };

  const reset = () => { setPhase("idle"); setCommandId(null); };

  return { phase, run, reset };
}
