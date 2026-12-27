-- Ejecutar en Supabase después de las migraciones anteriores.
begin;
create schema if not exists vault;
create extension if not exists supabase_vault with schema vault;

create table if not exists roly_private.intentos_resumen (
  cajero_id uuid primary key references public.perfiles(id) on delete cascade,
  fallos integer not null default 0,
  ultimo_fallo timestamptz
);
revoke all on roly_private.intentos_resumen from public, anon, authenticated;

create or replace function public.configurar_clave_resumen(p_accion text, p_clave text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_nombre constant text := 'pollos_roly_resumen_turno';
  v_id uuid;
begin
  perform roly_private.exigir_admin();
  select id into v_id from vault.secrets where name = v_nombre;
  case p_accion
    when 'estado' then
      return jsonb_build_object('configured', v_id is not null);
    when 'ver' then
      return jsonb_build_object('configured', v_id is not null, 'password',
        (select decrypted_secret from vault.decrypted_secrets where id = v_id));
    when 'guardar' then
      if p_clave is null or length(btrim(p_clave)) < 6 or length(p_clave) > 128 then
        raise exception 'La contraseña debe tener entre 6 y 128 caracteres.';
      end if;
      if v_id is null then
        perform vault.create_secret(p_clave, v_nombre);
      else
        perform vault.update_secret(v_id, p_clave);
      end if;
    when 'eliminar' then
      delete from vault.secrets where id = v_id;
    else
      raise exception 'Acción no válida.';
  end case;
  -- Reiniciar solo los intentos fallidos al cambiar o eliminar la clave.
  delete from roly_private.intentos_resumen where fallos > 0;
  return jsonb_build_object('configured', p_accion = 'guardar');
end $$;

create or replace function public.consultar_resumen_turno(p_turno uuid, p_clave text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cajero uuid := auth.uid();
  v_intento roly_private.intentos_resumen;
  v_clave text;
  v_resumen jsonb;
begin
  if not roly_private.es_cajero() or not exists (
    select 1 from public.turnos_caja t where t.id = p_turno and t.cierre is null
      and t.cajero_id = v_cajero and t.sucursal_id = roly_private.cajero_sucursal()
  ) then
    raise exception 'Se requiere un turno propio abierto.' using errcode = '42501';
  end if;

  -- Serializar los intentos del mismo cajero, incluso desde varias pestañas.
  insert into roly_private.intentos_resumen(cajero_id) values (v_cajero) on conflict do nothing;
  select * into v_intento from roly_private.intentos_resumen where cajero_id = v_cajero for update;
  if v_intento.ultimo_fallo <= now() - interval '1 minute' then
    v_intento.fallos := 0;
  end if;
  if v_intento.fallos >= 5 then
    return jsonb_build_object('error', 'Demasiados intentos. Esperá un minuto para volver a intentar.');
  end if;
  select decrypted_secret into v_clave from vault.decrypted_secrets where name = 'pollos_roly_resumen_turno';
  if v_clave is null then
    return jsonb_build_object('error', 'Administración debe configurar la contraseña del resumen.');
  end if;
  if p_clave is distinct from v_clave then
    update roly_private.intentos_resumen set fallos = v_intento.fallos + 1, ultimo_fallo = now()
      where cajero_id = v_cajero;
    return jsonb_build_object('error', 'Contraseña incorrecta.');
  end if;
  delete from roly_private.intentos_resumen where cajero_id = v_cajero;

  -- Agrupar en la base para incluir todas las líneas del turno, sin paginación.
  with pedidos as (
    select id, estado, total, tipo_servicio from public.pedidos where turno_id = p_turno
  ), vendidos as (
    select d.nombre_producto as name, sum(d.cantidad) as quantity, sum(d.subtotal) as subtotal,
           max(pr.foto_path) as "photoPath"
    from pedidos p join public.detalle_pedido d on d.pedido_id = p.id
    join public.productos pr on pr.id = d.producto_id
    where p.estado <> 'Cancelado' and p.tipo_servicio is distinct from 'Consumo interno'
    group by d.nombre_producto
  )
  select jsonb_build_object(
    'completed', count(*) filter (where estado <> 'Cancelado'),
    'cancelled', count(*) filter (where estado = 'Cancelado'),
    'total', coalesce(sum(total) filter (where estado <> 'Cancelado'), 0),
    'soldProducts', coalesce((select jsonb_agg(v order by quantity desc, name) from vendidos v), '[]'::jsonb)
  ) into v_resumen from pedidos;
  return v_resumen;
end $$;

revoke all on function public.configurar_clave_resumen(text,text), public.consultar_resumen_turno(uuid,text) from public, anon;
grant execute on function public.configurar_clave_resumen(text,text), public.consultar_resumen_turno(uuid,text) to authenticated;
insert into public.roly_schema_version(version) values(51) on conflict do nothing;
notify pgrst, 'reload schema';
commit;
