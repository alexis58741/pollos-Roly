'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Bell, Check, ChevronRight, CupSoda, Megaphone, Package, RefreshCw, X } from 'lucide-react';
import { loadStockAlerts, transferBeverageStock } from '../app/beverages/actions';
import { loadCashierNotices } from '../app/cajero/actions';
import type { Data } from '../lib/data';
import { inventoryAlerts } from '../lib/admin-selectors';
import { beverageNotice, type Notice } from '../lib/notifications';
import { useNoticeFeed } from './useNoticeFeed';

type Props = {
  account: string;
  branches: { id: string; name: string }[];
  branch: string;
  admin?: Data;
  light: boolean;
  onTransferred: () => void;
};

async function loadAnnouncements() {
  const result = await loadCashierNotices();
  return { error: result.error, items: result.notices?.map(row => ({
    id: 'aviso-' + row.id, version: row.createdAt, title: row.title, body: row.body,
    category: `Comunicado · ${row.priority} · ${row.date}`,
  })) };
}

function noticeKey(item: Notice) {
  return item.id + ':' + item.version;
}

function NoticeIcon({ item }: { item: Notice }) {
  const Icon = item.beverage ? CupSoda : item.branch ? Package : Megaphone;
  return <Icon size={20} aria-hidden="true" />;
}

export default function NotificationCenter({ account, branches, branch, admin, light, onTransferred }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const [pending, setPending] = useState<string[][]>([]);
  const [quantity, setQuantity] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [permission, setPermission] = useState<NotificationPermission | null>(null);
  const scope = 'pollos-roly:avisos:' + account;

  const loadStock = useCallback(async () => {
    const result = await loadStockAlerts();
    if (!result.alerts) return { error: result.error || 'No se pudo consultar el stock.' };
    const names = new Map(branches.map(b => [b.id, b.name]));
    const items = result.alerts.map(row => beverageNotice(row, names.get(row.branchId) || 'Sucursal'));
    if (admin) {
      const active = new Set(admin.branches.filter(b => b.active).map(b => b.id));
      const paused = new Set(admin.products.filter(p => !p.active).map(p => p.id));
      const excluded = new Set(admin.snackStocks.filter(s => paused.has(s.product)).map(s => s.id));
      const others = result.inventory?.map(row => ({
        id: row.referencia_id, branch: row.sucursal_id, name: row.nombre, unit: row.unidad,
        quantity: Number(row.cantidad), minimum: Number(row.minimo),
      })) ?? inventoryAlerts({ ...admin, beverageStocks: [] });
      for (const row of others) {
        if (!active.has(row.branch) || excluded.has(row.id)) continue;
        const status = row.quantity === 0 ? 'Sin stock' : row.quantity === row.minimum ? 'En el mínimo' : 'Por debajo del mínimo';
        items.push({
          id: 'stock-' + row.id, version: status, branch: row.branch, category: 'Inventario',
          title: `${row.name} · ${status}`,
          body: `${names.get(row.branch)} · Disponible: ${row.quantity} ${row.unit} · Mínimo: ${row.minimum}`,
        });
      }
    }
    return { items, error: result.error };
  }, [branches, admin]);

  useEffect(() => {
    if (typeof Notification !== 'undefined') setPermission(Notification.permission);
  }, []);

  const notify = useCallback((fresh: Notice[]) => {
    if (dialog.current?.open) return;
    if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        for (const item of fresh) {
          const alert = new Notification(item.title, { body: item.body, tag: item.id });
          alert.onclick = () => { window.focus(); setOpen(true); alert.close(); };
        }
        return;
      } catch { /* En Android puede estar disponible solo el aviso dentro de la aplicación. */ }
    }
    setPending(queue => [...queue, fresh.map(noticeKey)]);
  }, []);
  const stock = useNoticeFeed(scope + ':stock', loadStock, 15000, notify);
  const announcements = useNoticeFeed(scope + ':comunicados', admin ? null : loadAnnouncements, 3000, notify);
  const receipts = { ...stock.receipts, ...announcements.receipts };
  const items = [...stock.items, ...announcements.items]
    .filter(item => branch === 'all' || !item.branch || item.branch === branch)
    .sort((a, b) => Number(!!receipts[a.id]?.read) - Number(!!receipts[b.id]?.read)
      || (receipts[b.id]?.received || 0) - (receipts[a.id]?.received || 0));
  const unread = items.filter(item => !receipts[item.id]?.read);
  const detail = items.find(item => noticeKey(item) === selected);
  const batch = pending[0];
  const preview = unread.filter(item => batch?.includes(noticeKey(item)));
  const first = preview[0];
  const dismiss = useCallback(() => setPending(queue => queue.slice(1)), []);
  useEffect(() => {
    if (!batch) return;
    if (!first) { dismiss(); return; }
    const timer = window.setTimeout(dismiss, 3000);
    return () => window.clearTimeout(timer);
  }, [batch, first?.id, dismiss]);

  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  function show(item?: Notice) {
    setPending([]);
    setSelected(item ? noticeKey(item) : '');
    if (item) (item.branch ? stock : announcements).read(item);
    setQuantity('');
    setError('');
    setOpen(true);
    dialog.current?.scrollTo(0, 0);
  }

  async function transfer(id: string) {
    setSaving(true);
    setError('');
    try {
      const result = await transferBeverageStock(id, Number(quantity));
      if (!result.ok) { setError(result.error || 'No se pudo trasladar la bebida.'); return; }
      setSelected('');
      setQuantity('');
      await stock.refresh();
      onTransferred();
    } catch { setError('No se pudo confirmar el traslado. Actualizá el stock.'); }
    finally { setSaving(false); }
  }

  async function enableNotifications() {
    try { setPermission(await Notification.requestPermission()); }
    catch { setError('Este dispositivo solo permite avisos dentro del sistema.'); }
  }

  const theme = light ? 'is-light' : '';
  const beverage = detail?.beverage;
  return <>
    <button type="button" className={admin ? 'icon-button notification roly-bell' : 'cashier-bell-button'}
      aria-label={unread.length ? `Notificaciones, ${unread.length} sin leer` : 'Notificaciones'}
      aria-haspopup="dialog" aria-expanded={open} onClick={() => show()}>
      <Bell size={19} />{unread.length > 0 && <span>{unread.length}</span>}
    </button>
    {first && !open && createPortal(
      <aside className={`roly-preview ${theme}`} role="status">
        <button type="button" onClick={() => show(preview.length === 1 ? first : undefined)}>
          <NoticeIcon item={first} />
          <span><strong>{first.title}</strong><small>{first.body}</small>
            {preview.length > 1 && <b>Ver las {preview.length} notificaciones</b>}
          </span>
        </button>
        <button type="button" aria-label="Descartar vista previa" onClick={dismiss}><X size={17} /></button>
      </aside>, document.body)}
    {open && createPortal(
      <dialog className={`roly-inbox ${theme}`} ref={dialog} aria-labelledby="roly-inbox-title" onClose={() => setOpen(false)}>
        <header>
          {detail && <button type="button" aria-label="Volver a las notificaciones" onClick={() => show()}><ArrowLeft size={19} /></button>}
          <h2 id="roly-inbox-title">{detail ? 'Detalle del aviso' : 'Notificaciones'}</h2>
          {!detail && <button type="button" aria-label="Actualizar notificaciones" onClick={() => { void stock.refresh(); void announcements.refresh(); }}><RefreshCw size={17} /></button>}
          <button type="button" aria-label="Cerrar notificaciones" onClick={() => dialog.current?.close()}><X size={20} /></button>
        </header>
        {[stock.error, announcements.error, error].map((message, index) => message && <p key={index} role="alert">{message}</p>)}
        {detail ? <article>
          <small>{detail.category} · Leído</small>
          <h3>{detail.title}</h3>
          <p>{detail.body}</p>
          {beverage?.name && beverage.warehouse > 0 && <form onSubmit={event => { event.preventDefault(); void transfer(beverage.id); }}>
            <label>Unidades del almacén<input type="number" min="1" max={beverage.warehouse} step="1" value={quantity} onChange={event => setQuantity(event.target.value)} required /></label>
            <button disabled={saving} type="submit">{saving ? 'Guardando…' : 'Pasar al freezer'}</button>
          </form>}
        </article> : <>
          {items.length === 0 && <p>No hay notificaciones por ahora.</p>}
          {items.map(item => <button key={noticeKey(item)} type="button" className="roly-notice" onClick={() => show(item)}>
            <NoticeIcon item={item} />
            <span>
              <small>{item.category} {receipts[item.id]?.read ? <span><Check size={13} /> Leído</span> : <b>Sin leer</b>}</small>
              <strong>{item.title}</strong>
              <small>{item.body}</small>
            </span>
            <ChevronRight size={16} />
          </button>)}
        </>}
        {(admin || permission === 'default') && <footer>
          {admin && <Link href="/admin/inventario">Revisar inventario</Link>}
          {permission === 'default' && <button type="button" onClick={enableNotifications}>Activar avisos en este dispositivo</button>}
        </footer>}
      </dialog>, document.body)}
  </>;
}
