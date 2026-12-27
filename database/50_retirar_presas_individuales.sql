-- Permite corregir el inventario retirando presas sueltas del turno.
-- Ejecutar después de database/49_ocho_presas_iguales.sql.
begin;

create or replace function public.retirar_presas_stock(
  p_turno uuid,
  p_preparacion text,
  p_ala integer,
  p_pechuga integer,
  p_contra integer,
  p_pierna integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_filas bigint;
  v_sucursal uuid;
  v_total integer;
begin
  if p_preparacion is null or p_preparacion not in ('Broaster','Brasa') then
    raise exception 'Selecciona Broaster o Brasa.' using errcode='22023';
  end if;
  if p_ala is null or p_pechuga is null or p_contra is null or p_pierna is null
     or p_ala < 0 or p_pechuga < 0 or p_contra < 0 or p_pierna < 0
     or p_ala > 10000 or p_pechuga > 10000 or p_contra > 10000 or p_pierna > 10000 then
    raise exception 'Las cantidades de presas no son válidas.' using errcode='22023';
  end if;
  v_total := p_ala + p_pechuga + p_contra + p_pierna;
  if v_total < 1 or v_total > 10000 then
    raise exception 'Indica al menos una presa para retirar.' using errcode='22023';
  end if;

  select t.sucursal_id into v_sucursal
    from public.turnos_caja t
    join public.perfiles p on p.id=t.cajero_id
   where t.id=p_turno and t.cajero_id=(select auth.uid()) and t.cierre is null
     and p.activo and p.rol='Cajero' and p.sucursal_id=t.sucursal_id
   for update of t;
  if not found then
    raise exception 'Abre una caja para retirar presas de este turno.' using errcode='42501';
  end if;

  if p_preparacion='Broaster' then
    update public.stock_presas_turno
       set broaster_alas=broaster_alas-p_ala,
           broaster_pechugas=broaster_pechugas-p_pechuga,
           broaster_contras=broaster_contras-p_contra,
           broaster_piernas=broaster_piernas-p_pierna,
           actualizado_en=now()
     where turno_id=p_turno
       and broaster_alas>=p_ala
       and broaster_pechugas>=p_pechuga
       and broaster_contras>=p_contra
       and broaster_piernas>=p_pierna;
  else
    update public.stock_presas_turno
       set espiedo_alas=espiedo_alas-p_ala,
           espiedo_pechugas=espiedo_pechugas-p_pechuga,
           espiedo_contras=espiedo_contras-p_contra,
           espiedo_piernas=espiedo_piernas-p_pierna,
           actualizado_en=now()
     where turno_id=p_turno
       and espiedo_alas>=p_ala
       and espiedo_pechugas>=p_pechuga
       and espiedo_contras>=p_contra
       and espiedo_piernas>=p_pierna;
  end if;
  get diagnostics v_filas = row_count;
  if v_filas=0 then
    raise exception 'No hay suficientes presas de esa preparación para restar.' using errcode='22023';
  end if;
end $$;

revoke all on function public.retirar_presas_stock(uuid,text,integer,integer,integer,integer) from public,anon;
grant execute on function public.retirar_presas_stock(uuid,text,integer,integer,integer,integer) to authenticated;
insert into public.roly_schema_version(version) values(50) on conflict do nothing;
notify pgrst,'reload schema';
commit;
