'use client';

import Image from 'next/image';
import { useRef, useState } from 'react';
import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import type { CashierOrder } from '../app/cajero/actions';
import { unlockShiftSummary, type ShiftSummary } from '../app/shift-summary';
import { productPhotoUrl } from '../lib/products';
import styles from './ShiftPassword.module.css';

type Props = { shiftId: string; orders: CashierOrder[]; money: (amount: number) => string };

export default function CashierShiftSummary({ shiftId, orders, money }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [unlocked, setUnlocked] = useState<{ shiftId: string; orders: CashierOrder[]; summary: ShiftSummary } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  // Un cambio de turno o una actualización de los pedidos invalida el resumen anterior.
  const summary = unlocked?.shiftId === shiftId && unlocked.orders === orders ? unlocked.summary : null;
  const label = summary ? 'Ocultar resumen del turno' : 'Ver resumen del turno';

  async function unlock() {
    if (!input.current || pending) return;
    setError('');
    setPending(true);
    const password = input.current.value;
    input.current.value = '';
    try {
      const result = await unlockShiftSummary(shiftId, password);
      if (!dialog.current?.open) return;
      if ('error' in result) {
        setError(result.error);
        input.current?.focus();
        return;
      }
      setUnlocked({ shiftId, orders, summary: result });
      dialog.current.close();
    } catch {
      if (dialog.current?.open) setError('No se pudo conectar. Volvé a intentar.');
    } finally {
      setPending(false);
    }
  }

  return <>
    <div className={styles.toggleRow}>
      <strong>Resumen del turno</strong>
      <button type="button" className={styles.eye} aria-label={label} title={label} aria-expanded={!!summary}
        disabled={pending} onClick={() => {
          if (summary) return setUnlocked(null);
          dialog.current?.showModal();
          input.current?.focus();
        }}>
        {summary ? <EyeOff size={19} /> : <Eye size={19} />}
      </button>
    </div>
    <dialog className={styles.dialog} ref={dialog} aria-labelledby="summary-title" onClose={() => {
      setError('');
      if (input.current) input.current.value = '';
    }}>
      <form onSubmit={event => { event.preventDefault(); void unlock(); }}>
        <h2 id="summary-title"><LockKeyhole size={20} />Resumen del turno</h2>
        <label>Contraseña del resumen
          <input type="password" ref={input} autoComplete="off" required maxLength={128} readOnly={pending} />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className={styles.actions}>
          <button type="button" onClick={() => dialog.current?.close()}>Cancelar</button>
          <button className={styles.primary} disabled={pending}>{pending ? 'Verificando…' : 'Ver resumen'}</button>
        </div>
      </form>
    </dialog>
    {summary && <>
      <div className="cashier-shift-summary">
        <article><small>COMPLETADAS</small><strong>{summary.completed}</strong></article>
        <article><small>ANULADAS</small><strong>{summary.cancelled}</strong></article>
        <article><small>TOTAL DEL TURNO</small><strong>{money(summary.total)}</strong></article>
      </div>
      <section className="cashier-sold-list">
        <h3>🍗 Platos vendidos en este turno</h3>
        {summary.soldProducts.map(product => <div key={product.name}>
          <strong className={styles.product}>
            {product.photoPath && <Image src={productPhotoUrl(product.photoPath)} alt="" width={32} height={32} unoptimized />}
            {product.name}
          </strong>
          <span>{product.quantity} unid.</span>
          <b>{money(product.subtotal)}</b>
        </div>)}
        {!summary.soldProducts.length && <p className="cashier-empty">Todavía no hay productos vendidos en este turno.</p>}
      </section>
    </>}
  </>;
}
