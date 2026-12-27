'use client';

import { useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, Trash2 } from 'lucide-react';
import { configureShiftPassword } from '../app/shift-summary';
import styles from './ShiftPassword.module.css';

export default function AdminShiftPassword() {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [visiblePassword, setVisiblePassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function manage(action: Parameters<typeof configureShiftPassword>[0], password?: string) {
    if (pending) return;
    setPending(true);
    setError('');
    setNotice('');
    setVisiblePassword('');
    try {
      const result = await configureShiftPassword(action, password);
      if (!dialog.current?.open) return;
      if ('error' in result) return setError(result.error);
      setConfigured(result.configured);
      if (action === 'ver') setVisiblePassword(result.password || '');
      if (action === 'guardar' || action === 'eliminar') {
        form.current?.reset();
        setConfirmDelete(false);
        setNotice(action === 'guardar' ? 'Contraseña guardada.' : 'Contraseña eliminada. El resumen quedó bloqueado.');
      }
    } catch {
      if (dialog.current?.open) setError('No se pudo conectar. Volvé a intentar.');
    } finally {
      setPending(false);
    }
  }

  return <>
    <button type="button" className={`button ${styles.settings}`} disabled={pending} onClick={() => {
      dialog.current?.showModal();
      void manage('estado');
    }}><KeyRound size={17} />Configuración de pedidos del cajero</button>
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="password-title" onClose={() => {
      form.current?.reset();
      setVisiblePassword('');
      setConfigured(null);
      setConfirmDelete(false);
      setNotice('');
      setError('');
    }}>
      <form ref={form} onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        if (fields.get('password') !== fields.get('repeat')) {
          setNotice('');
          return setError('Las contraseñas no coinciden.');
        }
        void manage('guardar', String(fields.get('password')));
      }}>
        <h2 id="password-title"><KeyRound size={20} />Contraseña del resumen del turno</h2>
        {confirmDelete ? <>
          <p>¿Eliminar la contraseña de todas las sucursales? El resumen quedará bloqueado hasta que guardes una nueva.</p>
          <div className={styles.actions}>
            <button type="button" disabled={pending} onClick={() => setConfirmDelete(false)}>Cancelar</button>
            <button type="button" className={styles.primary} disabled={pending} onClick={() => void manage('eliminar')}>Sí, eliminar</button>
          </div>
        </> : <>
          <p>Esta clave permite ver los totales y los platos vendidos desde el historial de caja de todas las sucursales.</p>
          {configured === null && pending && <p role="status">Consultando configuración…</p>}
          {configured && <>
            <div className={styles.controls}>
              <button type="button" disabled={pending} onClick={() => visiblePassword ? setVisiblePassword('') : void manage('ver')}>
                {visiblePassword ? <><EyeOff size={16} />Ocultar contraseña</> : <><Eye size={16} />Ver contraseña</>}
              </button>
              <button type="button" disabled={pending} onClick={() => {
                setVisiblePassword(''); setConfirmDelete(true); setError(''); setNotice('');
              }}><Trash2 size={16} />Eliminar</button>
            </div>
            {visiblePassword && <output className={styles.secret}>{visiblePassword}</output>}
          </>}
          {configured !== null && <>
            <label>{configured ? 'Nueva contraseña' : 'Crear contraseña'}
              <input name="password" type="password" autoComplete="new-password" required minLength={6} maxLength={128} placeholder="Mínimo 6 caracteres" disabled={pending} />
            </label>
            <label>Repetir contraseña
              <input name="repeat" type="password" autoComplete="new-password" required minLength={6} maxLength={128} disabled={pending} />
            </label>
          </>}
          {notice && <p role="status">{notice}</p>}
          <div className={styles.actions}>
            <button type="button" onClick={() => dialog.current?.close()}>Cerrar</button>
            {configured !== null && <button className={styles.primary} disabled={pending}>{configured ? 'Actualizar contraseña' : 'Guardar contraseña'}</button>}
          </div>
        </>}
        {error && <p role="alert">{error}</p>}
      </form>
    </dialog>
  </>;
}
