'use server';
import { requireAdmin } from '../../lib/supabase/server';
import { DbRow, mapBusinessSettings, mapDatabase, Tables } from '../../lib/supabase/mapping';
import type { Mutation } from '../../lib/supabase/operations';
import type { Data } from '../../lib/data';
import { MAX_PHOTO_SIZE, photoExtension, productDetails } from '../../lib/products';
import { validatePurchaseDraft } from '../../lib/purchases';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';

const tables = ['sucursales','perfiles','personal_operativo','categorias','productos','insumos','proveedores','compras','stock_snacks','stock_bebidas','comunicados','pagos_personal','movimientos_financieros','turnos_caja','movimientos_caja','pedidos','detalle_pedido','pagos_pedido','configuracion'];
type Client = Awaited<ReturnType<typeof requireAdmin>>['db'];
async function readData(db: Client, userId: string) {
  const entries = await Promise.all(tables.map(async table => {
    const rows: DbRow[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await db.from(table).select('*').order('id').range(offset, offset + 999);
      if (error) throw new Error(`No se pudo cargar ${table}. ${friendly(error)}`);
      rows.push(...data);
      if (data.length < 1000) break;
    }
    return [table, rows] as const;
  }));
  return mapDatabase(Object.fromEntries(entries) as Tables, userId);
}
function friendly(error: { message?: string; code?: string }) {
  if (error.code === '23505') return 'Ya existe un registro con esos datos. Actualiza la pantalla antes de volver a guardar.';
  if (error.code === '42501') return 'No tienes permiso para esta operación. Comprueba tu perfil de administrador.';
  if (error.code === '42P01' || error.code === 'PGRST205') return 'Falta instalar el inventario de bebidas. Ejecuta database/15_inventario_bebidas.sql en Supabase y actualiza los datos.';
  if (error.code === '23503') return 'El registro relacionado ya no existe. Actualiza la pantalla.';
  if (error.code === '42703' || error.code === 'PGRST204') return 'Falta actualizar los productos. Ejecuta database/03_productos_pollos.sql en el SQL Editor de Supabase y actualiza los datos.';
  return error.message || 'No se pudo conectar con la base de datos.';
}
export async function loadAdminData(): Promise<{ data?: Data; error?: string }> {
  try { const { db, user } = await requireAdmin(); return { data: await readData(db, user.id) }; }
  catch (error) { return { error: error instanceof Error ? error.message : 'No se pudieron cargar los datos.' }; }
}

export type AttendanceRecord = { id: string; employeeId: string; name: string; role: string; branch: string; timestamp: string; exitTimestamp: string | null; lateMinutes: number; fineAmount: number };

export type AttendanceDiscountPreview = { amount: number; count: number; minutes: number };

export async function loadAttendanceDiscountPreview(employeeId: string, paymentDate: string): Promise<{ preview?: AttendanceDiscountPreview; error?: string }> {
  try {
    const { db } = await requireAdmin();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(employeeId)) throw new Error('Selecciona un empleado válido.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate) || Number.isNaN(Date.parse(paymentDate))) throw new Error('Selecciona una fecha de pago válida.');
    const { data: attendances, error: attendanceError } = await db.from('asistencias').select('id').or(`personal_id.eq.${employeeId},empleado_id.eq.${employeeId}`).lte('fecha', paymentDate);
    if (attendanceError) {
      if (attendanceError.code === '42703' || attendanceError.code === 'PGRST204') throw new Error('Falta habilitar asistencia para personal. Ejecuta database/25_personal_sin_cuenta.sql en Supabase.');
      throw new Error(friendly(attendanceError));
    }
    if (!attendances?.length) return { preview: { amount: 0, count: 0, minutes: 0 } };
    const { data: fines, error: fineError } = await db.from('multas_asistencia').select('monto,monto_descontado,minutos_tarde').in('asistencia_id', attendances.map(row => row.id)).eq('estado', 'Pendiente');
    if (fineError) {
      if (fineError.code === '42P01' || fineError.code === 'PGRST205' || fineError.code === '42703' || fineError.code === 'PGRST204') throw new Error('Falta habilitar los descuentos de tardanza en nómina. Ejecuta database/29_descuentos_multa_pagos_personal.sql en Supabase.');
      throw new Error(friendly(fineError));
    }
    const pending = (fines || []).map(fine => ({ amount: Math.max(0, Number(fine.monto || 0) - Number(fine.monto_descontado || 0)), minutes: Number(fine.minutos_tarde || 0) })).filter(fine => fine.amount > 0);
    return { preview: { amount: Math.round(pending.reduce((sum, fine) => sum + fine.amount, 0) * 100) / 100, count: pending.length, minutes: pending.reduce((sum, fine) => sum + fine.minutes, 0) } };
  } catch (error) { return { error: error instanceof Error ? error.message : 'No se pudo calcular el descuento por tardanza.' }; }
}

export async function loadAttendanceRecords(date: string): Promise<{ records?: AttendanceRecord[]; error?: string }> {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw new Error('Selecciona una fecha válida.');
    const { db } = await requireAdmin();
    const { data: entries, error } = await db.from('asistencias').select('id,empleado_id,personal_id,registrada_en,salida_en').eq('fecha', date).order('registrada_en', { ascending: false });
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') throw new Error('Falta configurar la asistencia. Ejecuta database/06_asistencia.sql y database/07_asistencia_biometrica.sql en Supabase.');
      if ((error.code === '42703' || error.code === 'PGRST204') && error.message?.includes('personal_id')) throw new Error('Falta habilitar asistencia para empleados sin cuenta. Ejecuta database/25_personal_sin_cuenta.sql en Supabase.');
      if (error.code === '42703' || error.code === 'PGRST204') throw new Error('Falta el campo de hora de salida. Ejecuta database/08_salida_asistencia.sql en Supabase.');
      throw new Error(error.code === '42501' ? 'Supabase no permite consultar las asistencias desde el administrador. Revisa las políticas del script 06.' : error.message);
    }
    if (!entries?.length) return { records: [] };
    const { data: schedule, error: scheduleError } = await db.from('configuracion').select('hora_entrada_asistencia,tolerancia_asistencia_minutos').eq('id', 1).maybeSingle();
    if (scheduleError) throw new Error(friendly(scheduleError));
    const { data: fines, error: finesError } = await db.from('multas_asistencia').select('asistencia_id,monto,minutos_tarde').in('asistencia_id', entries.map(entry => entry.id));
    if (finesError) {
      if (finesError.code === '42P01' || finesError.code === 'PGRST205') throw new Error('Falta habilitar las multas automáticas. Ejecuta database/21_multas_asistencia.sql en Supabase.');
      throw new Error(finesError.message);
    }
    const fineByAttendanceId = new Map((fines || []).map(fine => [fine.asistencia_id, fine]));
    const ids = [...new Set(entries.map(entry => entry.empleado_id).filter((id): id is string => Boolean(id)))];
    const { data: profiles, error: profilesError } = await db.from('perfiles').select('id,nombre,apellido,rol,sucursal_id,pago_diario_semana,pago_diario_fin_semana').in('id', ids);
    if (profilesError) throw new Error(profilesError.message);
    const byId = new Map((profiles || []).map(profile => [profile.id, profile]));
    const personalIds = [...new Set(entries.map(entry => entry.personal_id).filter((id): id is string => Boolean(id)))];
    const { data: staff, error: staffError } = personalIds.length
      ? await db.from('personal_operativo').select('id,nombre,rol,sucursal_id,pago_diario_semana,pago_diario_fin_semana').in('id', personalIds)
      : { data: [], error: null };
    if (staffError) throw new Error(staffError.message);
    const dataPersonal = new Map((staff || []).map(person => [person.id, person]));
    return { records: entries.map(entry => {
      const profile = byId.get(entry.empleado_id);
      const fine = fineByAttendanceId.get(entry.id);
      const [year, month, day] = date.split('-').map(Number);
      const [hour, minute] = String(schedule?.hora_entrada_asistencia || '00:00').slice(0, 5).split(':').map(Number);
      const deadline = Date.UTC(year, month - 1, day, hour, minute + Number(schedule?.tolerancia_asistencia_minutos || 0)) + 4 * 60 * 60 * 1000;
      const calculatedLate = schedule?.hora_entrada_asistencia
        ? Math.max(0, Math.ceil((Date.parse(entry.registrada_en) - deadline) / 60000))
        : 0;
      const lateMinutes = Math.max(Number(fine?.minutos_tarde || 0), calculatedLate);
      const person = entry.personal_id ? dataPersonal.get(entry.personal_id) : profile;
      const isWeekend = new Date(`${date}T12:00:00Z`).getUTCDay() === 0 || new Date(`${date}T12:00:00Z`).getUTCDay() === 6;
      const dailyPay = Number(isWeekend ? person?.pago_diario_fin_semana || 0 : person?.pago_diario_semana || 0);
      const calculatedFine = dailyPay > 0 ? Math.round((dailyPay / 480) * lateMinutes * 100) / 100 : 0;
      return {
        id: entry.id,
        employeeId: entry.empleado_id || entry.personal_id,
        name: entry.personal_id ? (dataPersonal.get(entry.personal_id)?.nombre || 'Personal sin nombre') : profile ? [profile.nombre, profile.apellido].filter(Boolean).join(' ').trim() || 'Sin nombre' : 'Usuario sin perfil',
        role: entry.personal_id ? (dataPersonal.get(entry.personal_id)?.rol || '—') : profile?.rol || '—',
        branch: entry.personal_id ? (dataPersonal.get(entry.personal_id)?.sucursal_id || '') : profile?.sucursal_id || '',
        timestamp: entry.registrada_en,
        exitTimestamp: entry.salida_en || null,
        lateMinutes,
        fineAmount: Number(fine?.monto || 0) || calculatedFine,
      };
    }) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'No se pudieron cargar las asistencias.' };
  }
}

export async function createSystemUser(input: { name: string; surname: string; phone: string; email: string; password: string; role: string; branch: string; weekdayDailyPay: number; weekendDailyPay: number }): Promise<{ ok: boolean; data?: Data; error?: string; message?: string }> {
  try {
    const { db, user } = await requireAdmin();
    const clean = (value: unknown, max: number, label: string, required = false) => {
      if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new Error(`Revisa ${label}.`);
      return value.trim();
    };
    const name = clean(input.name, 100, 'el nombre', true);
    const surname = clean(input.surname, 100, 'el apellido', true);
    const phone = clean(input.phone, 30, 'el teléfono');
    const email = clean(input.email, 254, 'el correo', true).toLowerCase();
    const password = clean(input.password, 128, 'la contraseña', true);
    const weekdayDailyPay = Number(input.weekdayDailyPay);
    const weekendDailyPay = Number(input.weekendDailyPay);
    for (const amount of [weekdayDailyPay, weekendDailyPay]) if (!Number.isFinite(amount) || amount < 0 || amount > 10000000 || Math.round(amount * 100) !== amount * 100) throw new Error('Escribe pagos diarios válidos en Bs.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Escribe un correo válido.');
    if (password.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.');
    if (!['Administrador','Cajero'].includes(input.role)) throw new Error('Solo puedes crear cuentas del sistema para Administrador o Cajero.');
    const branch = clean(input.branch, 36, 'la sucursal');
    if (branch && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(branch)) throw new Error('Selecciona una sucursal válida.');
    if (branch) {
      const { data: branchRow, error } = await db.from('sucursales').select('id').eq('id', branch).eq('activa', true).maybeSingle();
      if (error || !branchRow) throw new Error('La sucursal está inactiva o no existe.');
    }
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) throw new Error('Falta la URL o la clave pública de Supabase.');
    // Cliente aislado y sin persistencia: el alta no reemplaza la sesión del administrador.
    const auth = createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data: created, error: authError } = await auth.auth.signUp({ email, password, options: { data: { nombre: name } } });
    if (authError) {
      if (authError.message.toLowerCase().includes('already registered')) throw new Error('Ese correo ya tiene una cuenta.');
      throw new Error(authError.message);
    }
    if (!created.user) throw new Error('Supabase no confirmó la creación de la cuenta.');
    const { error: profileError } = await db.from('perfiles').update({ nombre: name, apellido: surname, telefono: phone, correo_contacto: email, rol: input.role, sucursal_id: branch || null, pago_diario_semana: weekdayDailyPay, pago_diario_fin_semana: weekendDailyPay, activo: true }).eq('id', created.user.id).select('id').single();
    if (profileError) throw new Error(`La cuenta se creó en Auth, pero no se pudo guardar el rol. Actualiza usuarios y edita el perfil. ${friendly(profileError)}`);
    return { ok: true, data: await readData(db, user.id), message: created.user.identities?.length === 0 ? 'Cuenta creada.' : 'Usuario creado. Si Supabase solicita confirmar el correo, recibirá un enlace para activar su acceso.' };
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : 'No se pudo crear el usuario.' }; }
}

export async function saveEmployeeFaceTemplate(personalId: string, descriptor: number[], consent: boolean): Promise<{ ok: boolean; error?: string }> {
  try {
    const { db } = await requireAdmin();
    if (consent !== true) throw new Error('Hace falta la autorización para guardar la plantilla facial del empleado.');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(personalId) || !Array.isArray(descriptor) || descriptor.length !== 1024 || !descriptor.every(value => Number.isFinite(value) && Math.abs(value) <= 10)) throw new Error('Los datos del rostro no son válidos.');
    const { data: employee, error: employeeError } = await db.from('personal_operativo').select('id,activo,rol').eq('id', personalId).maybeSingle();
    if (employeeError || !employee || !employee.activo || !['Supervisor','Cocinero','Mesero','Repartidor','Limpieza'].includes(employee.rol)) throw new Error('El empleado no está activo o no pertenece al personal operativo.');
    const { data: existing, error: existingError } = await db.from('plantillas_faciales').select('id').eq('personal_id', personalId).maybeSingle();
    if (existingError) throw new Error('Falta habilitar el almacenamiento facial para empleados. Ejecuta database/25_personal_sin_cuenta.sql en Supabase.');
    const result = existing
      ? await db.from('plantillas_faciales').update({ descriptor }).eq('id', existing.id).select('id').single()
      : await db.from('plantillas_faciales').insert({ personal_id: personalId, descriptor }).select('id').single();
    if (result.error) throw new Error(result.error.code === '42501' ? 'Supabase no permitió guardar el rostro. Ejecuta database/25_personal_sin_cuenta.sql en Supabase.' : result.error.message);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'No se pudo guardar la plantilla facial.' };
  }
}

export async function saveAdminMutation(op: Mutation, photoForm?: FormData): Promise<{ ok: boolean; data?: Data; settings?: Data['settings']; error?: string; warning?: string }> {
  let committed = false;
  try {
    const { db, user } = await requireAdmin();
    if (!op || !op.record || typeof op.create !== 'boolean') throw new Error('Operación inválida.');
    const r = op.record;
    const str = (key: string, optional = false) => {
      if (typeof r[key] !== 'string' || String(r[key]).length > 2000 || (!optional && !String(r[key]).trim())) throw new Error(`Revisa el campo ${key}.`);
      return String(r[key]).trim();
    };
    const uuid = (key: string, optional = false) => { if (optional && (r[key] === '' || r[key] === null || r[key] === undefined)) return null; const value = str(key); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new Error(`Selecciona un valor válido para ${key}.`); return value; };
    const num = (key: string, zero = false, integer = false) => { const value = r[key]; if (typeof value !== 'number' || !Number.isFinite(value) || value < (zero ? 0 : .01) || value > 10000000 || (integer && !Number.isInteger(value)) || Math.abs(value * 100 - Math.round(value * 100)) > .000001) throw new Error(`Revisa el monto o cantidad: ${key}.`); return value; };
    const bool = (key: string) => { if (typeof r[key] !== 'boolean') throw new Error(`Revisa ${key}.`); return r[key] as boolean; };
    const choice = (key: string, allowed: string[]) => { const value = str(key); if (!allowed.includes(value)) throw new Error(`Valor no permitido en ${key}.`); return value; };
    const date = (key: string) => { const value = str(key); if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) throw new Error('La fecha no es válida.'); return value; };
    const run = async (name: string, args: Record<string, unknown>) => { const { error } = await db.rpc(name, args); if (error) throw new Error(friendly(error)); };
    const write = async (table: string, values: DbRow) => {
      const id = uuid('id');
      const query = op.create ? db.from(table).insert({ id, ...values }) : db.from(table).update(values).eq('id', id);
      const { error } = await query.select('id').single();
      if (error) throw new Error(friendly(error));
    };
    switch (op.collection) {
      case 'categories': {
        const name = str('name'); const active = bool('active');
        if (name.length > 80) throw new Error('El nombre de la categoría debe tener hasta 80 caracteres.');
        if (!op.create) {
          const id = uuid('id');
          const existing = await db.from('categorias').select('nombre').eq('id', id).single();
          if (existing.error) throw new Error(friendly(existing.error));
          if (!active) {
            const linked = await db.from('productos').select('id').eq('categoria_id', id).limit(1);
            if (linked.error) throw new Error(friendly(linked.error));
            if (linked.data.length) throw new Error('Esta categoría tiene productos. Cámbialos de categoría antes de archivarla.');
          }
          if (['snacks', 'bebidas'].includes(existing.data.nombre.trim().toLowerCase()) && name.trim().toLowerCase() !== existing.data.nombre.trim().toLowerCase()) {
            const table = existing.data.nombre.trim().toLowerCase() === 'snacks' ? 'stock_snacks' : 'stock_bebidas';
            const stock = await db.from(table).select('id,productos!inner(categoria_id)').eq('productos.categoria_id', id).limit(1);
            if (stock.error) throw new Error(friendly(stock.error));
            if (stock.data.length) throw new Error('Esta categoría controla existencias. Conserva su nombre mientras tenga inventario asociado.');
          }
        }
        await write('categorias', { nombre: name, activa: active }); break;
      }
      case 'branches': await write('sucursales', { nombre: str('name'), direccion: str('address', true), telefono: str('phone', true), activa: bool('active') }); break;
      case 'products': {
        const id = uuid('id');
        const details = productDetails(r);
        const productName = str('name'); const active = bool('active');
        if (productName.length > 100) throw new Error('El nombre del producto admite hasta 100 caracteres.');
        // Comprobar la migración antes de crear categorías o subir fotografías.
        const existing = await db.from('productos').select('id,foto_path,categoria_id').eq('id', id).maybeSingle();
        if (existing.error) throw new Error(friendly(existing.error));
        if (!op.create && !existing.data) throw new Error('El producto ya no existe. Actualiza los datos.');
        const oldPhoto = existing.data?.foto_path || '';
        if (r.photoPath && r.photoPath !== oldPhoto) throw new Error('La fotografía debe cargarse desde el formulario.');
        let photoPath = r.photoPath ? oldPhoto : '';
        const photo = photoForm?.get('photo');
        let bytes: Uint8Array | undefined; let extension = '';
        if (photo instanceof File && photo.size > 0) {
          if (photo.size > MAX_PHOTO_SIZE) throw new Error('La fotografía debe pesar como máximo 5 MB.');
          bytes = new Uint8Array(await photo.arrayBuffer());
          extension = photoExtension(bytes, photo.type);
        }
        const name = str('category');
        const { data: categories, error } = await db.from('categorias').select('id,nombre,activa');
        if (error) throw new Error(friendly(error));
        let category = categories.find(c => c.nombre.trim().toLowerCase() === name.toLowerCase());
        if (category && !category.activa) throw new Error('La categoría está archivada. Reactívala en el apartado Categorías antes de usarla.');
        if (!category) {
          const inserted = await db.from('categorias').insert({ nombre: name }).select('id,nombre,activa').single();
          if (inserted.error) {
            const retry = await db.from('categorias').select('id,nombre,activa');
            category = retry.data?.find(c => c.nombre.trim().toLowerCase() === name.toLowerCase());
            if (!category) throw new Error(friendly(inserted.error));
          } else category = inserted.data;
        }
        if (!category.activa) throw new Error('La categoría está archivada. Reactívala antes de usarla.');
        if (!op.create && existing.data?.categoria_id !== category.id) {
          const beverageStock = await db.from('stock_bebidas').select('id').eq('producto_id', id).limit(1);
          if (beverageStock.error) throw new Error(friendly(beverageStock.error));
          if (beverageStock.data.length && category.nombre.trim().toLowerCase() !== 'bebidas') throw new Error('Este producto tiene inventario de bebidas. No lo cambies de categoría mientras tenga stock asociado.');
        }
        if (bytes) {
          photoPath = `${id}/${crypto.randomUUID()}.${extension}`;
          const { error: uploadError } = await db.storage.from('productos').upload(photoPath, bytes, { contentType: (photo as File).type, upsert: false });
          if (uploadError) throw new Error(`No se pudo subir la fotografía. ${uploadError.message}. Comprueba que ejecutaste 03_productos_pollos.sql.`);
        }
        await write('productos', { nombre: productName, categoria_id: category.id, activo: active, ...details, foto_path: photoPath });
        // Solo retirar la anterior después de confirmar el guardado del producto.
        // Si el resultado de una escritura es incierto, conservar el archivo evita romper una foto guardada.
        if (oldPhoto && oldPhoto !== photoPath) await db.storage.from('productos').remove([oldPhoto]).catch(() => {});
        break;
      }
      case 'stock': await write('insumos', { nombre: str('name'), sucursal_id: uuid('branch'), cantidad: num('quantity', true), minimo: num('minimum', true), unidad: choice('unit', ['unidades','kg','litros','paquetes']) }); break;
      case 'employees': await write('personal_operativo', { nombre: str('name'), rol: choice('role', ['Supervisor','Cocinero','Mesero','Repartidor','Limpieza']), sucursal_id: uuid('branch'), telefono: str('phone', true), pago_diario_semana: num('weekdayDailyPay', true), pago_diario_fin_semana: num('weekendDailyPay', true), activo: bool('active') }); break;
      case 'suppliers': await write('proveedores', { nombre: str('name'), contacto: str('contact', true), telefono: str('phone', true), nit: str('nit', true), activo: bool('active') }); break;
      case 'snackStocks': await write('stock_snacks', { producto_id: uuid('product'), sucursal_id: uuid('branch'), cantidad: num('quantity', true, true), minimo: num('minimum', true, true) }); break;
      case 'beverageStocks': {
        const productId = uuid('product'); const branchId = uuid('branch');
        const freezer = num('freezer', true, true); const warehouse = num('warehouse', true, true); const minimum = num('minimum', true, true);
        const { data: product, error: productError } = await db.from('productos').select('id,categorias!inner(nombre)').eq('id', productId).maybeSingle();
        if (productError || !product || String((product.categorias as { nombre?: string } | null)?.nombre || '').trim().toLowerCase() !== 'bebidas') throw new Error('Selecciona un producto de la categoría Bebidas.');
        const { data: branchRow, error: branchError } = await db.from('sucursales').select('id').eq('id', branchId).eq('activa', true).maybeSingle();
        if (branchError || !branchRow) throw new Error('Selecciona una sucursal activa.');
        const { error } = await db.from('stock_bebidas').upsert({ producto_id: productId, sucursal_id: branchId, cantidad_freezer: freezer, cantidad_almacen: warehouse, minimo: minimum }, { onConflict: 'producto_id,sucursal_id' });
        if (error) throw new Error(friendly(error));
        break;
      }
      case 'notices': await write('comunicados', { titulo: str('title'), mensaje: str('body'), sucursal_id: r.branch === 'all' ? null : uuid('branch'), prioridad: choice('priority', ['Normal','Importante','Urgente']), publicado: bool('active'), fecha: date('date') }); break;
      case 'users': {
        if (op.create) throw new Error('Crea la cuenta en Supabase → Authentication → Users. Después actualiza esta pantalla para asignarle sucursal y permisos.');
        const id = uuid('id'); const role = choice('role', ['Administrador','Cajero']); const active = bool('active');
        if (id === user.id && (role !== 'Administrador' || !active)) throw new Error('No puedes quitarte el acceso de administrador desde tu propia sesión.');
        const { error } = await db.from('perfiles').update({ nombre: str('name'), apellido: '', correo_contacto: str('email'), sucursal_id: uuid('branch', true), rol: role, pago_diario_semana: num('weekdayDailyPay', true), pago_diario_fin_semana: num('weekendDailyPay', true), activo: active }).eq('id', id).select('id').single();
        if (error) throw new Error(friendly(error)); break;
      }
      case 'staffPayments': {
        const schemaCheck = await db.from('pagos_personal').select('nombre_empleado,tipo_pago,observaciones,monto_bruto,descuento_tardanza').limit(0);
        if (schemaCheck.error && (schemaCheck.error.code === '42703' || schemaCheck.error.code === 'PGRST204')) throw new Error('Falta actualizar Pagos al Personal. Ejecuta database/10_pago_personal_formulario.sql y database/29_descuentos_multa_pagos_personal.sql en Supabase.');
        if (schemaCheck.error) throw new Error(friendly(schemaCheck.error));
        const employeeId = uuid('employee', true);
        const paymentDate = date('date');
        let employeeName = str('employeeName', true);
        let branchId = uuid('branch');
        const grossAmount = num('grossAmount');
        const paymentType = choice('paymentType', ['Pago Diario','Pago Semanal','Pago Quincenal','Pago Mensual','Horas Extra','Bono','Otro']);
        const concept = str('concept');
        const observations = str('observations', true);
        const method = choice('method', ['Efectivo','QR','Tarjeta']);
        const status = choice('status', ['Pendiente','Pagado']);
        if (employeeId) {
          const { data: employee, error } = await db.from('personal_operativo').select('nombre,sucursal_id,activo').eq('id', employeeId).maybeSingle();
          if (error || !employee || (op.create && !employee.activo)) throw new Error('Selecciona un empleado activo o escribe su nombre manualmente.');
          employeeName ||= employee.nombre;
          branchId = employee.sucursal_id;
        } else if (!employeeName) throw new Error('Escribe el nombre del empleado.');
        if (employeeName.length > 160) throw new Error('El nombre del empleado admite hasta 160 caracteres.');
        if (op.create && employeeId) {
          const { error } = await db.rpc('registrar_pago_personal_con_multas', { p_personal: employeeId, p_monto_bruto: grossAmount, p_fecha: paymentDate, p_tipo_pago: paymentType, p_concepto: concept, p_observaciones: observations, p_metodo: method, p_estado: status });
          if (error) {
            if (error.code === 'PGRST202' || error.code === '42883' || error.code === '42703' || error.code === 'PGRST204') throw new Error('Falta activar el descuento automático de tardanzas. Ejecuta database/29_descuentos_multa_pagos_personal.sql en Supabase y actualiza los datos.');
            throw new Error(friendly(error));
          }
        } else {
          const amount = op.create ? grossAmount : num('amount', true);
          const discount = op.create ? 0 : num('lateFineDiscount', true);
          const storedGross = op.create ? grossAmount : num('grossAmount');
          await write('pagos_personal', {
            personal_id: employeeId,
            nombre_empleado: employeeName,
            sucursal_id: branchId,
            tipo_pago: paymentType,
            monto_bruto: storedGross,
            descuento_tardanza: discount,
            monto: amount,
            concepto: concept,
            observaciones: observations,
            periodo: `${paymentDate.slice(0, 7)}-01`,
            fecha: paymentDate,
            metodo: method,
            estado: status,
          });
        }
        break;
      }
      case 'finances': if (!op.create) throw new Error('Los movimientos contabilizados se corrigen con una contrapartida.'); else { await write('movimientos_financieros', { tipo: choice('type', ['Ingreso','Egreso']), sucursal_id: uuid('branch'), monto: num('amount'), categoria: str('category'), descripcion: str('description'), fecha: date('date'), metodo: choice('method', ['Efectivo','QR','Tarjeta']) }); break; }
      case 'purchases': if (op.create) await run('registrar_compra', { p_proveedor: uuid('supplier'), p_insumo: uuid('stock'), p_cantidad: num('quantity'), p_costo: num('unitCost'), p_fecha: date('date'), p_observaciones: str('notes', true) }); else { if (r.status !== 'Anulada') throw new Error('Una compra registrada solo puede anularse.'); await run('anular_compra', { p_compra: uuid('id') }); } break;
      case 'purchaseDocuments': {
        if (!op.create) throw new Error('Una compra registrada solo puede anularse.');
        const draft = validatePurchaseDraft(r);
        const { error } = await db.rpc('registrar_compra_multiple', { p_documento: draft.id, p_sucursal: draft.branch, p_proveedor: draft.supplier || null, p_comprobante: draft.receipt, p_fecha: draft.date, p_observaciones: draft.notes, p_items: draft.items.map(i => ({ insumo_id: i.stock, nombre: i.name, unidad: i.unit, cantidad: i.quantity, costo_unitario: i.unitCost })) });
        if (error?.code === 'PGRST202' || error?.code === '42883') throw new Error('Falta actualizar Compras. Ejecuta database/04_compras_multiples.sql en el SQL Editor de Supabase y actualiza los datos.');
        if (error) throw new Error(friendly(error));
        break;
      }
      case 'shifts': if (op.create) await run('abrir_turno', { p_sucursal: uuid('branch'), p_fondo: num('opening', true), p_observaciones: str('notes', true) }); else await run('cerrar_turno', { p_turno: uuid('id'), p_contado: num('counted', true), p_observaciones: str('notes', true) }); break;
      case 'cashMovements': if (!op.create) throw new Error('Un movimiento de caja no puede editarse.'); else { await run('registrar_movimiento_caja', { p_turno: uuid('shift'), p_tipo: choice('type', ['Ingreso','Egreso']), p_monto: num('amount'), p_concepto: str('concept') }); break; }
      case 'orders': if (op.create) throw new Error('Los pedidos se registrarán desde el punto de venta.'); else { await run('cambiar_estado_pedido', { p_pedido: uuid('id'), p_estado: choice('status', ['En preparación','Listo para entregar','Entregado','Cancelado']) }); break; }
      case 'profile': await run('actualizar_mi_perfil', { p_nombre: str('name'), p_apellido: str('surname', true), p_telefono: str('phone', true), p_correo_contacto: str('email', true) }); break;
      case 'settings': {
        const values = {
          nombre: str('name'), telefono: str('phone', true),
          direccion: str('address', true), mensaje_ticket: str('message', true),
        };
        const { data: saved, error } = await db.from('configuracion')
          .update(values).eq('id', 1).select('nombre,telefono,direccion,mensaje_ticket').maybeSingle();
        if (error?.code === '42501') {
          throw new Error('Supabase bloqueó la edición del negocio. Ejecutá el script 54 en Supabase y volvé a guardar.');
        }
        if (error) throw new Error('No se pudo confirmar el guardado del negocio. Revisá la conexión y volvé a intentar.');
        if (!saved) throw new Error('No se actualizó la configuración del negocio. Revisá el registro de configuración y los permisos del administrador.');
        // La fila devuelta confirma la escritura sin recargar las ventas y demás módulos.
        return { ok: true, settings: mapBusinessSettings(saved) };
      }
      default: throw new Error('Operación no permitida.');
    }
    committed = true;
    try { return { ok: true, data: await readData(db, user.id) }; }
    catch { return { ok: true, warning: 'Guardado en Supabase. No se pudo refrescar la pantalla; pulsa Actualizar datos. No repitas el registro.' }; }
  } catch (error) { return { ok: committed, error: error instanceof Error ? error.message : 'No se pudo guardar en Supabase.' }; }
}

/** Elimina físicamente un insumo solo si no forma parte del historial de compras. */
export async function deleteStockRecord(id: string): Promise<{ ok: boolean; data?: Data; error?: string }> {
  let deleted = false;
  try {
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error('Selecciona un insumo válido.');
    }
    const { db, user } = await requireAdmin();
    const { error } = await db.rpc('eliminar_insumo', { p_insumo: id });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') {
        throw new Error('Falta habilitar la eliminación segura de insumos. Ejecuta database/17_eliminar_insumo.sql en Supabase.');
      }
      if (error.code === '23503' || error.message?.includes('insumo_con_compras')) {
        throw new Error('No se puede eliminar este insumo porque aparece en compras registradas. Puedes editarlo para corregir sus datos y conservar el historial.');
      }
      throw new Error(friendly(error));
    }
    deleted = true;
    try { return { ok: true, data: await readData(db, user.id) }; }
    catch { return { ok: true, error: 'Insumo eliminado en Supabase. Actualiza los datos para refrescar la lista.' }; }
  } catch (error) {
    return deleted
      ? { ok: true, error: 'Insumo eliminado en Supabase. Actualiza los datos para refrescar la lista.' }
      : { ok: false, error: error instanceof Error ? error.message : 'No se pudo eliminar el insumo.' };
  }
}

/** Elimina una sucursal únicamente si no tiene datos relacionados que deban conservarse. */
export async function deleteBranchRecord(id: string): Promise<{ ok: boolean; data?: Data; error?: string }> {
  let deleted = false;
  try {
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error('Selecciona una sucursal válida.');
    }
    const { db, user } = await requireAdmin();
    const { error } = await db.rpc('eliminar_sucursal_si_sin_datos', { p_sucursal: id });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') {
        throw new Error('Falta habilitar la eliminación segura de sucursales. Ejecuta database/35_eliminar_sucursal.sql en Supabase.');
      }
      if (error.code === '23503' || error.message?.includes('sucursal_con_datos')) {
        throw new Error('No se puede eliminar esta sucursal porque tiene información vinculada. Desactívala para conservar el historial.');
      }
      throw new Error(friendly(error));
    }
    deleted = true;
    try { return { ok: true, data: await readData(db, user.id) }; }
    catch { return { ok: true, error: 'Sucursal eliminada. Actualiza los datos para refrescar la lista.' }; }
  } catch (error) {
    return deleted
      ? { ok: true, error: 'Sucursal eliminada. Actualiza los datos para refrescar la lista.' }
      : { ok: false, error: error instanceof Error ? error.message : 'No se pudo eliminar la sucursal.' };
  }
}

/** Elimina productos o categorías sin relaciones, conservando el historial comercial. */
export async function deleteCatalogRecord(kind: 'product' | 'category', id: string): Promise<{ ok: boolean; data?: Data; error?: string }> {
  let deleted = false;
  try {
    if (!['product', 'category'].includes(kind) || typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error('Selecciona un registro válido del catálogo.');
    }
    const { db, user } = await requireAdmin();
    const table = kind === 'product' ? 'productos' : 'categorias';
    const { data: existing, error: lookupError } = await db.from(table).select(kind === 'product' ? 'foto_path' : 'id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(friendly(lookupError));
    if (!existing) throw new Error('El registro ya no existe. Actualiza los datos.');
    const photoPath = kind === 'product' && 'foto_path' in existing ? existing.foto_path : null;
    const { error } = await db.rpc('eliminar_catalogo_sin_referencias', { p_tipo: kind, p_id: id });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') {
        throw new Error('Falta habilitar la eliminación segura del catálogo. Ejecuta database/36_eliminar_catalogo.sql en Supabase.');
      }
      if (error.code === '23503' || error.message?.includes('catalogo_con_referencias')) {
        throw new Error(kind === 'product'
          ? 'No se puede eliminar este producto porque ya tiene ventas o inventario relacionado. Puedes pausarlo para conservar el historial.'
          : 'No se puede eliminar esta categoría porque tiene productos relacionados. Mueve o elimina esos productos primero.');
      }
      throw new Error(friendly(error));
    }
    deleted = true;
    if (typeof photoPath === 'string' && photoPath) {
      await db.storage.from('productos').remove([photoPath]);
    }
    try { return { ok: true, data: await readData(db, user.id) }; }
    catch { return { ok: true, error: 'Registro eliminado. Actualiza los datos para refrescar el catálogo.' }; }
  } catch (error) {
    return deleted
      ? { ok: true, error: 'Registro eliminado. Actualiza los datos para refrescar el catálogo.' }
      : { ok: false, error: error instanceof Error ? error.message : 'No se pudo eliminar el registro.' };
  }
}

/** Elimina la cuenta de autenticación y el perfil solo cuando no hay registros históricos asociados. */
export async function deleteSystemUser(id: string): Promise<{ ok: boolean; data?: Data; error?: string }> {
  try {
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error('Selecciona un usuario válido.');
    }
    const { db, user } = await requireAdmin();
    const { error } = await db.rpc('eliminar_usuario_sistema', { p_usuario: id });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') {
        throw new Error('Falta habilitar la eliminación segura de usuarios. Ejecuta database/18_eliminar_usuario.sql en Supabase.');
      }
      if (error.code === '23503' || error.message?.includes('usuario_con_historial')) {
        throw new Error('No se puede eliminar esta cuenta porque tiene asistencias, ventas u otros registros asociados. Desactívala para conservar el historial.');
      }
      if (error.message?.includes('usuario_propio')) throw new Error('No puedes eliminar la cuenta con la que iniciaste sesión.');
      throw new Error(friendly(error));
    }
    try { return { ok: true, data: await readData(db, user.id) }; }
    catch { return { ok: true, error: 'Cuenta eliminada. Actualiza los datos para refrescar la lista.' }; }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'No se pudo eliminar el usuario.' };
  }
}

export type AttendanceTimeSettings = { time: string; toleranceMinutes: number };

export async function loadAttendanceTimeSettings(): Promise<{ settings?: AttendanceTimeSettings; error?: string }> {
  try {
    const { db } = await requireAdmin();
    const { data, error } = await db.from('configuracion').select('hora_entrada_asistencia,tolerancia_asistencia_minutos').eq('id', 1).single();
    if (error) {
      if (error.code === '42703' || error.code === 'PGRST204') throw new Error('Falta habilitar la multa automática. Ejecuta database/21_multas_asistencia.sql en Supabase.');
      throw new Error(friendly(error));
    }
    return { settings: { time: data.hora_entrada_asistencia ? String(data.hora_entrada_asistencia).slice(0, 5) : '', toleranceMinutes: data.tolerancia_asistencia_minutos ?? 0 } };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'No se pudo cargar el horario general.' };
  }
}

export async function saveAttendanceTimeSettings(input: AttendanceTimeSettings): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) throw new Error('Indica una hora válida.');
    if (!Number.isInteger(input.toleranceMinutes) || input.toleranceMinutes < 0 || input.toleranceMinutes > 180) throw new Error('La tolerancia debe estar entre 0 y 180 minutos.');
    const { db } = await requireAdmin();
    const { error } = await db.rpc('guardar_tiempo_asistencia', { p_hora: `${input.time}:00`, p_tolerancia: input.toleranceMinutes });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') throw new Error('Falta habilitar el guardado del horario. Ejecuta database/31_guardar_tiempo_asistencia.sql en Supabase y vuelve a intentar.');
      if (error.code === '42703' || error.code === 'PGRST204') throw new Error('Falta habilitar la multa automática. Ejecuta database/21_multas_asistencia.sql en Supabase.');
      throw new Error(friendly(error));
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'No se pudo guardar el horario general.' };
  }
}
