import { useCallback, useEffect, useRef, useState } from 'react';
import { getAccount, type Account } from './accountApi';
import { resetPurchaseSession } from './purchaseApi';

// Only a change notification crosses tabs. The server supplies the current identity.
const changedKey = 'goulash-account-change';

export function useAccountSession() {
  const [account, setAccount] = useState<Account | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const owner = useRef<string | null>(null);
  const generation = useRef(0);

  const accept = useCallback((next: Account | null) => {
    if (owner.current !== (next?.id ?? null)) resetPurchaseSession();
    owner.current = next?.id ?? null;
    setAccount(next);
    setStatus('ready');
  }, []);

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    try {
      const next = await getAccount(AbortSignal.timeout(6000));
      if (request === generation.current) accept(next);
    } catch {
      if (request === generation.current) setStatus('error');
    }
  }, [accept]);

  useEffect(() => {
    void refresh();
    function changed(event: StorageEvent) {
      if (event.key === changedKey) {
        setStatus('loading');
        void refresh();
      }
    }
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', changed);
    return () => {
      generation.current++;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', changed);
    };
  }, [refresh]);

  const change = useCallback((next: Account | null) => {
    generation.current++;
    accept(next);
    try { localStorage.setItem(changedKey, String(Date.now())); } catch { /* Focus still revalidates the session. */ }
  }, [accept]);
  return { account, status, change, refresh };
}
