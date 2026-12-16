-- Añade Brasa y A la plancha a la personalización de presas.
-- Estas dos preparaciones y Espiedo descuentan del inventario Espiedo;
-- Broaster continúa descontando de su inventario independiente.
begin;

create or replace function roly_private.validar_personalizacion_pollo(
  p_producto uuid, p_cantidad integer, p_personalizacion jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_producto record;
  v_eleccion jsonb;
  v_acompanamientos jsonb;
  v_presa text;
  v_preparacion text;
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
    raise exception 'Configura la presa, preparación y acompañamientos de cada porción.';
  end if;
  for v_eleccion in select value from jsonb_array_elements(p_personalizacion) as e(value) loop
    if jsonb_typeof(v_eleccion)<>'object' then raise exception 'Una personalización no es válida.'; end if;
    v_presa:=v_eleccion->>'piece';
    v_preparacion:=v_eleccion->>'preparation';
    v_acompanamientos:=v_eleccion->'accompaniments';
    if v_presa is null or v_presa not in ('Pechuga','Ala','Pierna','Contra') then raise exception 'Selecciona una presa válida.'; end if;
    if (v_producto.tipo_presas='breast_wing' and v_presa not in ('Pechuga','Ala')) or
       (v_producto.tipo_presas='leg_thigh' and v_presa not in ('Pierna','Contra')) then
      raise exception 'La presa elegida no está disponible para este producto.';
    end if;
    if v_preparacion is null or v_preparacion not in ('Brasa','A la plancha','Espiedo','Broaster') then
      raise exception 'Selecciona Brasa, A la plancha, Espiedo o Broaster.';
    end if;
    if v_acompanamientos is null or jsonb_typeof(v_acompanamientos)<>'array' then raise exception 'Selecciona los acompañamientos de la porción.'; end if;
    if exists(select 1 from jsonb_array_elements_text(v_acompanamientos) a(value) where value not in ('Arroz','Fideo','Papa')) then
      raise exception 'Hay un acompañamiento no válido.';
    end if;
    if (select count(*) from jsonb_array_elements_text(v_acompanamientos)) <>
       (select count(distinct value) from jsonb_array_elements_text(v_acompanamientos)) then raise exception 'No repitas acompañamientos.'; end if;
  end loop;
end $$;
revoke all on function roly_private.validar_personalizacion_pollo(uuid,integer,jsonb) from public,anon,authenticated;

create or replace function roly_private.descontar_stock_presas()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_turno uuid; v_choice jsonb; v_piece text; v_prep text; v_column text; v_filas bigint;
begin
  if tg_op='UPDATE' and coalesce(old.personalizacion,'[]'::jsonb)=coalesce(new.personalizacion,'[]'::jsonb) then return new; end if;
  select p.turno_id into v_turno from public.pedidos p where p.id=new.pedido_id;
  if v_turno is null then return new; end if;

  if tg_op='UPDATE' then
    for v_choice in select x from jsonb_array_elements(coalesce(old.personalizacion,'[]'::jsonb)) x loop
      v_piece:=v_choice->>'piece';
      v_prep:=case v_choice->>'preparation' when 'Broaster' then 'broaster' when 'Espiedo' then 'espiedo' when 'Brasa' then 'espiedo' when 'A la plancha' then 'espiedo' else null end;
      if v_prep is null then raise exception 'La preparación anterior de la presa no es válida.'; end if;
      v_column:=v_prep||'_'||case v_piece when 'Ala' then 'alas' when 'Pechuga' then 'pechugas' when 'Contra' then 'contras' when 'Pierna' then 'piernas' else null end;
      if v_column is null then raise exception 'La presa anterior no es válida.'; end if;
      execute format('update public.stock_presas_turno set %I=%I+1, actualizado_en=now() where turno_id=$1',v_column,v_column) using v_turno;
    end loop;
  end if;

  for v_choice in select x from jsonb_array_elements(coalesce(new.personalizacion,'[]'::jsonb)) x loop
    v_piece:=v_choice->>'piece';
    v_prep:=case v_choice->>'preparation' when 'Broaster' then 'broaster' when 'Espiedo' then 'espiedo' when 'Brasa' then 'espiedo' when 'A la plancha' then 'espiedo' else null end;
    if v_prep is null then raise exception 'La preparación seleccionada no es válida.'; end if;
    v_column:=v_prep||'_'||case v_piece when 'Ala' then 'alas' when 'Pechuga' then 'pechugas' when 'Contra' then 'contras' when 'Pierna' then 'piernas' else null end;
    if v_column is null then raise exception 'La presa seleccionada no es válida.'; end if;
    execute format('update public.stock_presas_turno set %I=%I-1, actualizado_en=now() where turno_id=$1 and %I>0',v_column,v_column,v_column) using v_turno;
    get diagnostics v_filas = row_count;
    if v_filas=0 then raise exception 'No hay suficiente stock % de la presa % en esta caja.',v_prep,v_piece; end if;
  end loop;
  return new;
end $$;
revoke all on function roly_private.descontar_stock_presas() from public,anon,authenticated;

insert into public.roly_schema_version(version) values(39) on conflict do nothing;
notify pgrst,'reload schema';
commit;
