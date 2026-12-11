import { redirect } from 'next/navigation';
import AttendanceCaptureClient from '../../../components/AttendanceCaptureClient';
import { localDate } from '../../../lib/data';
import { createClient } from '../../../lib/supabase/server';

export const dynamic = 'force-dynamic';

/** Permite que un Cajero renueve su propia plantilla facial con su sesión activa. */
export default async function UpdateCashierFacePage() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect('/login');

  const { data: profile } = await db.from('perfiles').select('nombre,apellido,rol,activo').eq('id', user.id).maybeSingle();
  if (!profile?.activo || profile.rol !== 'Cajero') redirect('/asistencia');

  const { data: attendance } = await db.from('asistencias').select('id').eq('empleado_id', user.id).eq('fecha', localDate()).maybeSingle();
  if (attendance) redirect('/cajero');

  const name = [profile.nombre, profile.apellido].filter(Boolean).join(' ').trim() || 'Cajero';
  return <AttendanceCaptureClient enrollmentName={name} enrollmentRole="Cajero" />;
}
