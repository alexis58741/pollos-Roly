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

export async function configureShiftPassword(action: PasswordAction, password?: string): Promise<PasswordResult> {
  const failure = { error: 'No se pudo gestionar la contraseña. Verificá tu sesión de administrador.' };
  try {
    const { db } = await requireAdmin();
    if (action === 'guardar' && (typeof password !== 'string' || password.trim().length < 6 || password.length > 128)) {
      return { error: 'Usá entre 6 y 128 caracteres.' };
    }
    const { data, error } = await db.rpc('configurar_clave_resumen', {
      p_accion: action, p_clave: action === 'guardar' ? password : null,
    });
    if (error?.code === 'PGRST202') return { error: 'Falta instalar el script 51 del resumen del turno en Supabase.' };
    if (error || typeof data?.configured !== 'boolean') return failure;
    return action === 'ver' && data.configured ? { configured: true, password: data.password } : { configured: data.configured };
  } catch {
    return failure;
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
