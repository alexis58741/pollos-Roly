-- Requiere personalización de pedidos (14) e inventario por turno (32).
begin;

do $$
begin
  if to_regclass('public.stock_presas_turno') is null or
     to_regprocedure('roly_private.validar_personalizacion_pollo(uuid,integer,jsonb)') is null then
    raise exception 'Ejecuta primero 14_personalizacion_pollo.sql y 32_stock_presas_por_turno.sql.';
  end if;
end $$;

create or replace function roly_private.presas_de_porcion(p_porcion jsonb)
returns table(presa text, preparacion text)
language sql immutable set search_path = '' as $$
  select corte->>'piece', corte->>'preparation'
  from jsonb_array_elements(
    case when p_porcion ? 'cuts' then p_porcion->'cuts' else '[]'::jsonb end
  ) as c(corte)
  union all
  select pieza, p_porcion->>'preparation'
  from jsonb_array_elements_text(
    case when p_porcion ? 'cuts' then '[]'::jsonb
    else coalesce(p_porcion->'pieces',jsonb_build_array(p_porcion->>'piece')) end
  ) as p(pieza);
$$;
revoke all on function roly_private.presas_de_porcion(jsonb) from public,anon,authenticated;

create or replace function roly_private.validar_personalizacion_pollo(
  p_producto uuid, p_cantidad integer, p_personalizacion jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_producto record;
  v_porcion jsonb;
  v_acompanamientos jsonb;
  v_presa record;
  v_cantidad integer;
  v_distintas integer;
  v_requeridas integer;
begin
  if jsonb_typeof(p_personalizacion) is distinct from 'array' then
    raise exception 'La personalización del producto debe ser una lista.';
  end if;
  select nombre, requiere_seleccion, tipo_presas into v_producto from public.productos where id=p_producto;
  if not found then raise exception 'El producto no existe.'; end if;
  if not v_producto.requiere_seleccion then
    if jsonb_array_length(p_personalizacion)>0 then raise exception 'Este producto no admite personalización de pollo.'; end if;
    return;
  end if;
  if jsonb_array_length(p_personalizacion)<>p_cantidad then
    raise exception 'Personaliza cada porción del pedido.';
  end if;
  v_requeridas:=case when v_producto.nombre ~* '^[[:space:]]*(1[[:space:]]*/[[:space:]]*4|cuarto)\y' then 2 else 1 end;

  for v_porcion in select value from jsonb_array_elements(p_personalizacion) loop
    if jsonb_typeof(v_porcion)<>'object' then raise exception 'Una personalización no es válida.'; end if;
    if (v_porcion ? 'cuts' and jsonb_typeof(v_porcion->'cuts')<>'array')
       or (v_porcion ? 'pieces' and jsonb_typeof(v_porcion->'pieces')<>'array') then
      raise exception 'Las presas de la porción deben ser una lista.';
    end if;
    select count(*), count(distinct presa) into v_cantidad,v_distintas
    from roly_private.presas_de_porcion(v_porcion);
    if (v_porcion ? 'cuts' and v_cantidad<>v_requeridas) or v_cantidad not in (1,2) then
      raise exception 'Selecciona la cantidad de presas que corresponde al plato.';
    end if;
    if v_distintas<>v_cantidad then raise exception 'Selecciona presas diferentes.'; end if;

    for v_presa in select * from roly_private.presas_de_porcion(v_porcion) loop
      if v_presa.presa not in ('Pechuga','Ala','Pierna','Contra') then raise exception 'Selecciona una presa válida.'; end if;
      if (v_producto.tipo_presas='breast_wing' and v_presa.presa not in ('Pechuga','Ala')) or
         (v_producto.tipo_presas='leg_thigh' and v_presa.presa not in ('Pierna','Contra')) then
        raise exception 'La presa elegida no está disponible para este producto y precio.';
      end if;
      if v_presa.preparacion is null or
         (v_porcion ? 'cuts' and v_presa.preparacion not in ('Brasa','Broaster')) or
         v_presa.preparacion not in ('Brasa','Broaster','Espiedo','A la plancha') then
        raise exception 'Selecciona Brasa o Broaster para cada presa.';
      end if;
    end loop;

    v_acompanamientos:=v_porcion->'accompaniments';
    if jsonb_typeof(v_acompanamientos) is distinct from 'array' then
      raise exception 'Selecciona los acompañamientos de la porción.';
    end if;
    if exists(select 1 from jsonb_array_elements_text(v_acompanamientos) a(value)
      where value is null or value not in ('Arroz','Fideo','Papa')) then
      raise exception 'Hay un acompañamiento no válido.';
    end if;
    if jsonb_array_length(v_acompanamientos) <>
       (select count(distinct value) from jsonb_array_elements_text(v_acompanamientos)) then
      raise exception 'No repitas acompañamientos.';
    end if;
  end loop;
end $$;
revoke all on function roly_private.validar_personalizacion_pollo(uuid,integer,jsonb) from public,anon,authenticated;

create or replace function roly_private.ajustar_stock_presas_turno(
  p_turno uuid, p_personalizacion jsonb, p_delta integer
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_corte record;
  v_columna text;
  v_stock text;
  v_filas bigint;
begin
  if p_delta is null or p_delta not in (-1,1) then raise exception 'El ajuste de stock no es válido.'; end if;
  for v_corte in
    select corte.* from jsonb_array_elements(coalesce(p_personalizacion,'[]'::jsonb)) as p(porcion)
    cross join lateral roly_private.presas_de_porcion(p.porcion) corte
  loop
    v_stock:=case v_corte.preparacion
      when 'Broaster' then 'broaster'
      when 'Brasa' then 'espiedo'
      when 'Espiedo' then 'espiedo'
      when 'A la plancha' then 'espiedo' end;
    v_columna:=v_stock||'_'||case v_corte.presa
      when 'Ala' then 'alas' when 'Pechuga' then 'pechugas'
      when 'Contra' then 'contras' when 'Pierna' then 'piernas' end;
    if v_columna is null then raise exception 'La presa o preparación no es válida.'; end if;

    execute format('update public.stock_presas_turno set %1$I=%1$I+$2, actualizado_en=now() where turno_id=$1 and ($2>0 or %1$I>0)',v_columna)
      using p_turno,p_delta;
    get diagnostics v_filas = row_count;
    if p_delta=-1 and v_filas=0 then
      raise exception 'No hay suficiente stock de % % en esta caja.',v_corte.presa,case when v_stock='broaster' then 'Broaster' else 'Brasa' end;
    end if;
  end loop;
end $$;
revoke all on function roly_private.ajustar_stock_presas_turno(uuid,jsonb,integer) from public,anon,authenticated;

create or replace function roly_private.descontar_stock_presas()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_turno uuid;
begin
  if old.personalizacion=new.personalizacion then return new; end if;
  select turno_id into v_turno from public.pedidos where id=new.pedido_id and estado<>'Cancelado';
  if v_turno is not null then
    perform roly_private.ajustar_stock_presas_turno(v_turno,old.personalizacion,1);
    perform roly_private.ajustar_stock_presas_turno(v_turno,new.personalizacion,-1);
  end if;
  return new;
end $$;
revoke all on function roly_private.descontar_stock_presas() from public,anon,authenticated;
drop trigger if exists detalle_pedido_stock_presas on public.detalle_pedido;
create trigger detalle_pedido_stock_presas after update of personalizacion on public.detalle_pedido
for each row execute function roly_private.descontar_stock_presas();

-- El cajero reemplaza el detalle completo al editar.
create or replace function roly_private.devolver_presas_detalle()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_turno uuid;
begin
  if old.personalizacion='[]'::jsonb then return old; end if;
  select turno_id into v_turno from public.pedidos where id=old.pedido_id and estado<>'Cancelado';
  if v_turno is not null then
    perform roly_private.ajustar_stock_presas_turno(v_turno,old.personalizacion,1);
  end if;
  return old;
end $$;
revoke all on function roly_private.devolver_presas_detalle() from public,anon,authenticated;
drop trigger if exists devolver_presas_detalle on public.detalle_pedido;
create trigger devolver_presas_detalle before delete on public.detalle_pedido
for each row execute function roly_private.devolver_presas_detalle();

create or replace function roly_private.devolver_presas_pedido_anulado()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_detalle record;
begin
  if new.turno_id is null then return new; end if;
  for v_detalle in select personalizacion from public.detalle_pedido where pedido_id=new.id loop
    perform roly_private.ajustar_stock_presas_turno(new.turno_id,v_detalle.personalizacion,1);
  end loop;
  return new;
end $$;
revoke all on function roly_private.devolver_presas_pedido_anulado() from public,anon,authenticated;
drop trigger if exists devolver_presas_pedido_anulado on public.pedidos;
create trigger devolver_presas_pedido_anulado after update of estado on public.pedidos
for each row when (old.estado <> 'Cancelado' and new.estado = 'Cancelado')
execute function roly_private.devolver_presas_pedido_anulado();

insert into public.roly_schema_version(version) values(42) on conflict do nothing;
notify pgrst,'reload schema';
commit;
