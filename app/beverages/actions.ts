'use server';

import { createClient } from '../../lib/supabase/server';
import { beverageAlerts, type BeverageAlert, type BeverageStockRow } from '../../lib/beverage-alerts';

async function access() {
  const db = await createClient();
  const { data: { user }, error } = await db.auth.getUser();
  if (error || !user) throw new Error('Inicia sesión nuevamente.');
  const { data: profile, error: profileError } = await db.from('perfiles').select('rol,activo,sucursal_id').eq('id', user.id).single();
  if (profileError || !profile?.activo || !['Administrador', 'Cajero'].includes(profile.rol)) throw new Error('No tienes acceso al stock de bebidas.');
  if (profile.rol === 'Cajero' && !profile.sucursal_id) throw new Error('Tu cuenta no tiene sucursal asignada.');
  return { db, profile };
}

export type InventoryAlert = { tipo: 'Insumo' | 'Snack'; referencia_id: string; sucursal_id: string; nombre: string; cantidad: number; minimo: number; unidad: string };

export async function loadStockAlerts(): Promise<{ alerts?: BeverageAlert[]; inventory?: InventoryAlert[]; error?: string }> {
  try {
    const { db, profile } = await access();
    let query = db.from('stock_bebidas').select('id,sucursal_id,cantidad_freezer,cantidad_almacen,minimo,producto:productos(nombre)');
    if (profile.rol === 'Cajero') query = query.eq('sucursal_id', profile.sucursal_id);
    const [{ data, error }, inventory] = await Promise.all([
      query.overrideTypes<BeverageStockRow[], { merge: false }>(),
      profile.rol === 'Administrador'
        ? db.from('alertas_stock').select('tipo,referencia_id,sucursal_id,nombre,cantidad,minimo,unidad').in('tipo', ['Insumo', 'Snack']).overrideTypes<InventoryAlert[], { merge: false }>()
        : null,
    ]);
    if (error) throw new Error(error.message);
    const alerts = beverageAlerts(data);
    // Caja puede ver el stock de una bebida pausada, pero no su ficha de venta.
    const unnamed = alerts.filter(row => !row.name);
    if (unnamed.length && profile.rol === 'Cajero') {
      const names = await db.rpc('nombres_alertas_bebidas');
      if (names.error) {
        const missing = ['PGRST202', '42883'].includes(names.error.code);
        return { alerts, error: missing
          ? 'Para identificar bebidas fuera del catálogo, pedile al administrador que ejecute database/55_nombres_alertas_bebidas.sql en Supabase.'
          : 'No se pudieron consultar los nombres de las bebidas fuera del catálogo.' };
      }
      const byId = new Map<string, string>(names.data.map((row: { id: string; nombre: string }) => [row.id, row.nombre]));
      for (const row of unnamed) row.name = byId.get(row.id);
    }
    return { alerts, inventory: inventory?.data ?? undefined, error: inventory?.error ? 'No se pudo actualizar el inventario de insumos y snacks.' : undefined };
  } catch (error) { return { error: error instanceof Error ? error.message : 'No se pudo consultar el stock de bebidas.' }; }
}

export async function transferBeverageStock(id: string, quantity: number): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(id) || !Number.isSafeInteger(quantity) || quantity <= 0) throw new Error('Selecciona una cantidad válida.');
    const { db } = await access();
    const { error } = await db.rpc('reponer_freezer_bebida', { p_stock: id, p_cantidad: quantity });
    if (error) throw new Error(error.code === 'PGRST202' || error.code === '42883' ? 'Ejecuta database/22_reposicion_bebidas.sql en Supabase.' : error.message);
    return { ok: true };
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : 'No se pudo trasladar la bebida.' }; }
}
