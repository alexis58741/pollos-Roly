'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { markRead, reconcileNotices, type Notice, type Receipts } from '../lib/notifications';

type Load = () => Promise<{ items?: Notice[]; error?: string }>;

function getReceipts(key: string): Receipts {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    if (saved && typeof saved === 'object') return saved;
  } catch { /* El navegador puede bloquear el almacenamiento. */ }
  return {};
}

export function useNoticeFeed(key: string, load: Load | null, interval: number, notify: (items: Notice[]) => void) {
  const [items, setItems] = useState<Notice[]>([]);
  const [error, setError] = useState('');
  const [receipts, setReceipts] = useState<Receipts>({});
  const current = useRef<Receipts | null>(null);
  const request = useRef(0);

  const save = useCallback((next: Receipts) => {
    const changed = JSON.stringify(current.current) !== JSON.stringify(next);
    if (!changed) return;
    current.current = next;
    setReceipts(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Se conserva en memoria. */ }
  }, [key]);

  const refresh = useCallback(async () => {
    if (!load) return;
    const id = ++request.current;
    try {
      const result = await load();
      if (id !== request.current) return;
      setError(result.error || '');
      if (!result.items) return;
      const { receipts: next, fresh } = reconcileNotices(current.current ?? getReceipts(key), result.items, Date.now());
      save(next);
      setItems(result.items);
      if (fresh.length) notify(fresh);
    } catch {
      if (id === request.current) setError('No se pudieron actualizar los avisos.');
    }
  }, [key, load, notify, save]);

  useEffect(() => {
    if (!load) return;
    let timer: number;
    let active = true;
    async function poll() {
      await refresh();
      if (active) timer = window.setTimeout(poll, interval);
    }
    void poll();
    return () => { active = false; request.current++; window.clearTimeout(timer); };
  }, [load, refresh, interval]);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== key) return;
      current.current = getReceipts(key);
      setReceipts(current.current);
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);

  function read(item: Notice) {
    if (current.current) save(markRead(current.current, item));
  }
  return { items, receipts, error, read, refresh };
}
