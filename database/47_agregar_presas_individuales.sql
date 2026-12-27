-- Ejecutar después de database/46_tipos_de_pedido.sql.
-- Permite ingresar presas sueltas al inventario del turno.
begin;

create or replace function public.agregar_presas_stock(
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
    raise exception 'Agrega entre 1 y 10000 presas.' using errcode='22023';
  end if;

  select t.sucursal_id into v_sucursal
    from public.turnos_caja t
    join public.perfiles p on p.id=t.cajero_id
   where t.id=p_turno and t.cajero_id=(select auth.uid()) and t.cierre is null
     and p.activo and p.rol='Cajero' and p.sucursal_id=t.sucursal_id
   for update of t;
  if not found then
    raise exception 'Abre una caja para registrar las presas en este turno.' using errcode='42501';
  end if;

  if p_preparacion='Broaster' then
    insert into public.stock_presas_turno as s(
      turno_id,sucursal_id,broaster_alas,broaster_pechugas,broaster_contras,broaster_piernas,
      espiedo_alas,espiedo_pechugas,espiedo_contras,espiedo_piernas
    ) values(p_turno,v_sucursal,p_ala,p_pechuga,p_contra,p_pierna,0,0,0,0)
    on conflict(turno_id) do update set
      broaster_alas=s.broaster_alas+excluded.broaster_alas,
      broaster_pechugas=s.broaster_pechugas+excluded.broaster_pechugas,
      broaster_contras=s.broaster_contras+excluded.broaster_contras,
      broaster_piernas=s.broaster_piernas+excluded.broaster_piernas,
      actualizado_en=now();
  else
    insert into public.stock_presas_turno as s(
      turno_id,sucursal_id,broaster_alas,broaster_pechugas,broaster_contras,broaster_piernas,
      espiedo_alas,espiedo_pechugas,espiedo_contras,espiedo_piernas
    ) values(p_turno,v_sucursal,0,0,0,0,p_ala,p_pechuga,p_contra,p_pierna)
    on conflict(turno_id) do update set
      espiedo_alas=s.espiedo_alas+excluded.espiedo_alas,
      espiedo_pechugas=s.espiedo_pechugas+excluded.espiedo_pechugas,
      espiedo_contras=s.espiedo_contras+excluded.espiedo_contras,
      espiedo_piernas=s.espiedo_piernas+excluded.espiedo_piernas,
      actualizado_en=now();
  end if;
end $$;

revoke all on function public.agregar_presas_stock(uuid,text,integer,integer,integer,integer) from public,anon;
grant execute on function public.agregar_presas_stock(uuid,text,integer,integer,integer,integer) to authenticated;
insert into public.roly_schema_version(version) values(47) on conflict do nothing;
notify pgrst,'reload schema';
commit;
