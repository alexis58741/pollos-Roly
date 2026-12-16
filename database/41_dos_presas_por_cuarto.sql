-- Cada cuarto nuevo puede guardar dos presas elegidas.
-- Requiere database/39_preparaciones_brasa_broaster.sql y database/32_stock_presas_por_turno.sql.
begin;

do $$ begin
  if to_regprocedure('roly_private.validar_personalizacion_pollo(uuid,integer,jsonb)') is null then
    raise exception 'Falta la personalización de pedidos. Ejecuta primero database/14_personalizacion_pollo.sql y 39_preparaciones_brasa_broaster.sql.';
  end if;
  if to_regclass('public.stock_presas_turno') is null then
    raise exception 'Falta el inventario de presas por caja. Ejecuta database/32_stock_presas_por_turno.sql.';
  end if;
end $$;

create or replace function roly_private.validar_personalizacion_pollo(
  p_producto uuid, p_cantidad integer, p_personalizacion jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_producto record;
  v_eleccion jsonb;
  v_piezas jsonb;
  v_presa text;
  v_preparacion text;
  v_acompanamientos jsonb;
begin
  if p_personalizacion is null or jsonb_typeof(p_personalizacion)<>'array' then
    raise exception 'La personalización del producto debe ser una lista.';
  end if;
  select requiere_seleccion,tipo_presas into v_producto from public.productos where id=p_producto;
  if not found then raise exception 'El producto no existe.'; end if;
  if not v_producto.requiere_seleccion then
    if jsonb_array_length(p_personalizacion)>0 then raise exception 'Este producto no admite personalización de pollo.'; end if;
    return;
  end if;
  if jsonb_array_length(p_personalizacion)<>p_cantidad then
    raise exception 'Configura dos presas, preparación y acompañamientos para cada cuarto.';
  end if;
  for v_eleccion in select value from jsonb_array_elements(p_personalizacion) as e(value) loop
    if jsonb_typeof(v_eleccion)<>'object' then raise exception 'Una personalización no es válida.'; end if;
    v_piezas:=v_eleccion->'pieces';
    -- Mantiene compatibilidad con pedidos antiguos que solo guardaban una presa.
    if v_piezas is null then v_piezas:=jsonb_build_array(v_eleccion->>'piece'); end if;
    if jsonb_typeof(v_piezas)<>'array' or jsonb_array_length(v_piezas) not in (1,2) then
      raise exception 'Selecciona dos presas para cada cuarto.';
    end if;
    if jsonb_array_length(v_piezas)=2 and
       (select count(distinct value) from jsonb_array_elements_text(v_piezas) as p(value))<>2 then
      raise exception 'Elige dos presas diferentes.';
    end if;
    for v_presa in select jsonb_array_elements_text(v_piezas) loop
      if v_presa not in ('Pechuga','Ala','Pierna','Contra') then raise exception 'Selecciona una presa válida.'; end if;
      if (v_producto.tipo_presas='breast_wing' and v_presa not in ('Pechuga','Ala')) or
         (v_producto.tipo_presas='leg_thigh' and v_presa not in ('Pierna','Contra')) then
        raise exception 'La presa elegida no está disponible para este producto y precio.';
      end if;
    end loop;
    v_preparacion:=v_eleccion->>'preparation';
    v_acompanamientos:=v_eleccion->'accompaniments';
    if v_preparacion is null or v_preparacion not in ('Brasa','Broaster','Espiedo','A la plancha') then raise exception 'Selecciona Brasa o Broaster.'; end if;
    if v_acompanamientos is null or jsonb_typeof(v_acompanamientos)<>'array' then raise exception 'Selecciona los acompañamientos de la porción.'; end if;
    if exists(select 1 from jsonb_array_elements_text(v_acompanamientos) a(value) where value not in ('Arroz','Fideo','Papa')) then
      raise exception 'Hay un acompañamiento no válido.';
    end if;
    if (select count(*) from jsonb_array_elements_text(v_acompanamientos)) <>
       (select count(distinct value) from jsonb_array_elements_text(v_acompanamientos)) then raise exception 'No repitas acompañamientos.'; end if;
  end loop;
end $$;
revoke all on function roly_private.validar_personalizacion_pollo(uuid,integer,jsonb) from public,anon,authenticated;

create or replace function roly_private.ajustar_stock_presas_turno(
  p_turno uuid, p_personalizacion jsonb, p_delta integer
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_eleccion jsonb;
  v_piezas jsonb;
  v_presa text;
  v_preparacion text;
  v_columna text;
  v_filas bigint;
begin
  if p_delta not in (-1,1) then raise exception 'El ajuste de stock no es válido.'; end if;
  for v_eleccion in select value from jsonb_array_elements(coalesce(p_personalizacion,'[]'::jsonb)) as e(value) loop
    v_piezas:=v_eleccion->'pieces';
    if v_piezas is null then v_piezas:=jsonb_build_array(v_eleccion->>'piece'); end if;
    v_preparacion:=case v_eleccion->>'preparation'
      when 'Broaster' then 'broaster'
      when 'Brasa' then 'espiedo'
      when 'Espiedo' then 'espiedo'
      when 'A la plancha' then 'espiedo'
      else null end;
    if v_preparacion is null then raise exception 'La preparación de la presa no es válida.'; end if;
    for v_presa in select jsonb_array_elements_text(v_piezas) loop
      v_columna:=v_preparacion||'_'||case v_presa
        when 'Ala' then 'alas'
        when 'Pechuga' then 'pechugas'
        when 'Contra' then 'contras'
        when 'Pierna' then 'piernas'
        else null end;
      if v_columna is null then raise exception 'La presa no es válida.'; end if;
      if p_delta=1 then
        execute format('update public.stock_presas_turno set %I=%I+1, actualizado_en=now() where turno_id=$1',v_columna,v_columna) using p_turno;
      else
        execute format('update public.stock_presas_turno set %I=%I-1, actualizado_en=now() where turno_id=$1 and %I>0',v_columna,v_columna,v_columna) using p_turno;
        get diagnostics v_filas = row_count;
        if v_filas=0 then raise exception 'No hay suficiente stock % de la presa % en esta caja.',v_preparacion,v_presa; end if;
      end if;
    end loop;
  end loop;
end $$;
revoke all on function roly_private.ajustar_stock_presas_turno(uuid,jsonb,integer) from public,anon,authenticated;

create or replace function roly_private.descontar_stock_presas()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_turno uuid;
begin
  if tg_op='UPDATE' and coalesce(old.personalizacion,'[]'::jsonb)=coalesce(new.personalizacion,'[]'::jsonb) then return new; end if;
  select p.turno_id into v_turno from public.pedidos p where p.id=new.pedido_id;
  if v_turno is null then return new; end if;
  if tg_op='UPDATE' then perform roly_private.ajustar_stock_presas_turno(v_turno,coalesce(old.personalizacion,'[]'::jsonb),1); end if;
  perform roly_private.ajustar_stock_presas_turno(v_turno,coalesce(new.personalizacion,'[]'::jsonb),-1);
  return new;
end $$;
revoke all on function roly_private.descontar_stock_presas() from public,anon,authenticated;

insert into public.roly_schema_version(version) values(41) on conflict do nothing;
notify pgrst,'reload schema';
commit;
