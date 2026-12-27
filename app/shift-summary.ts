'use server';

import { requireAdmin, requireCashier } from '../lib/supabase/server';

export type ShiftSummary = {
  completed: number;
  cancelled: number;
  total: number;
  soldProducts: { name: string; photoPath: string | null; quantity: number; subtotal: number }[];
};

type PasswordAction = 'estado' | 'ver' | 'guardar' | 'eliminar';
type PasswordResult = { configured: boolean; password?: string } | { error: string };

function passwordError(error: { code: string; message: string }) {
  // Los detalles de Postgres pueden incluir parámetros. Solo mostrar mensajes propios.
  if (error.code === 'PGRST202') return 'Falta instalar el script 51 del resumen del turno en Supabase.';
  if (error.code === 'PGRST301' || error.code === 'PGRST303') return 'Tu sesión terminó. Volvé a iniciar sesión.';
  if (/requires a WHERE clause|safeupdate/i.test(error.message)) {
    return 'Supabase bloqueó la limpieza de intentos. Ejecutá el script 52 y volvé a guardar.';
  }
  if (error.code === '42501') {
    return /administrador activo/i.test(error.message)
      ? 'Se necesita una cuenta de administrador activa.'
      : 'Supabase denegó el acceso al almacenamiento del resumen. Revisá los permisos de la función y de Vault.';
  }
  if (error.code === '23505') return 'Ya se creó una contraseña. Cerrá y volvé a abrir la configuración.';
  if (['42883', '42P01', '3F000'].includes(error.code)) return 'Falta una función o tabla del resumen. Revisá el script 51 y Vault en Supabase.';
  if (error.code === 'P0001' && /entre 6 y 128/.test(error.message)) return 'Usá entre 6 y 128 caracteres.';
  const code = /^(?:PGRST\d{3}|[A-Z0-9]{5})$/.test(error.code) ? ` (${error.code})` : '';
  return `No se pudo completar la operación en Supabase${code}. Volvé a intentarlo.`;
}

export async function configureShiftPassword(action: PasswordAction, password?: string): Promise<PasswordResult> {
  const admin = await requireAdmin().catch(() => null);
  if (!admin) return { error: 'No se pudo verificar la cuenta de administrador. Revisá la conexión y tu sesión.' };
  try {
    const { db } = admin;
    if (action === 'guardar' && (typeof password !== 'string' || password.trim().length < 6 || password.length > 128)) {
      return { error: 'Usá entre 6 y 128 caracteres.' };
    }
    const { data, error } = await db.rpc('configurar_clave_resumen', {
      p_accion: action, p_clave: action === 'guardar' ? password : null,
    });
    if (error) return { error: passwordError(error) };
    if (typeof data?.configured !== 'boolean') return { error: 'Supabase devolvió una respuesta inesperada. Volvé a abrir la configuración.' };
    return action === 'ver' && data.configured ? { configured: true, password: data.password } : { configured: data.configured };
  } catch {
    return { error: 'No se pudo conectar con Supabase. Volvé a intentar.' };
  }
}

export async function unlockShiftSummary(shiftId: string, password: string): Promise<ShiftSummary | { error: string }> {
  const failure = { error: 'No se pudo abrir el resumen. Verificá tu sesión y el turno actual.' };
  try {
    const { db } = await requireCashier();
    if (typeof password !== 'string' || !password || password.length > 128) return { error: 'Ingresá la contraseña del resumen.' };
    const { data, error } = await db.rpc('consultar_resumen_turno', { p_turno: shiftId, p_clave: password });
    if (error?.code === 'PGRST202') return { error: 'El resumen todavía no está habilitado. Consultá con Administración.' };
    return error || !data ? failure : data;
  } catch {
    return failure;
  }
}
