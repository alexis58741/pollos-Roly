-- Requiere 14_personalizacion_pollo.sql y las migraciones de inventario vigentes.
begin;

alter table public.pedidos add column if not exists tipo_servicio text;
alter table public.pedidos
  drop constraint if exists pedidos_total_check,
  drop constraint if exists pedidos_tipo_servicio_check,
  add constraint pedidos_tipo_servicio_check
    check (tipo_servicio in ('Mesa','Para llevar','Consumo interno')),
  add constraint pedidos_total_check
    check (case when tipo_servicio='Consumo interno' then total=0 else total>0 end);

alter table public.detalle_pedido
  drop constraint if exists detalle_pedido_precio_unitario_check,
  add constraint detalle_pedido_precio_unitario_check check (precio_unitario>=0);

create or replace function roly_private.guardar_consumo_interno(
  p_turno uuid, p_pedido uuid, p_cliente text, p_items jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_turno public.turnos_caja;
  v_pedido public.pedidos;
  v_id uuid:=p_pedido;
  v_item record;
  v_producto record;
  v_stock integer;
  v_cliente text:=coalesce(nullif(trim(p_cliente),''),'Consumo interno');
begin
  perform roly_private.exigir_cajero_o_admin();
  select * into v_turno from public.turnos_caja where id=p_turno for update;
  if not found or v_turno.cierre is not null then
    raise exception 'Abre un turno para registrar el consumo interno.';
  end if;
  if roly_private.es_cajero() and
     (v_turno.cajero_id is distinct from auth.uid() or v_turno.sucursal_id is distinct from roly_private.cajero_sucursal()) then
    raise exception 'Solo puedes registrar consumo interno en tu turno.' using errcode='42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'El pedido necesita productos.'; end if;
  if jsonb_array_length(p_items) not between 1 and 100 then raise exception 'El pedido necesita productos.'; end if;
  if exists(select 1 from jsonb_to_recordset(p_items) as x(producto_id uuid,cantidad numeric)
      where producto_id is null or cantidad is null or cantidad not between 1 and 100000 or cantidad<>trunc(cantidad)) then
    raise exception 'Cantidad de producto inválida.';
  end if;
  if (select count(distinct producto_id) from jsonb_to_recordset(p_items) as x(producto_id uuid))<>jsonb_array_length(p_items) then
    raise exception 'Agrupa los productos repetidos en una sola línea.';
  end if;

  if v_id is null then
    insert into public.pedidos(sucursal_id,turno_id,cliente,estado,total,creado_por,tipo_servicio)
    values(v_turno.sucursal_id,p_turno,v_cliente,'Entregado',0,auth.uid(),'Consumo interno')
    returning id into v_id;
  else
    select * into v_pedido from public.pedidos where id=v_id and turno_id=p_turno for update;
    if not found or v_pedido.estado='Cancelado' or v_pedido.tipo_servicio is distinct from 'Consumo interno' then
      raise exception 'Solo puedes editar así un consumo interno vigente de tu turno.';
    end if;
    for v_item in select producto_id,cantidad from public.detalle_pedido
      where pedido_id=v_id and descuenta_stock order by producto_id
    loop
      update public.stock_snacks set cantidad=cantidad+v_item.cantidad
      where producto_id=v_item.producto_id and sucursal_id=v_turno.sucursal_id;
    end loop;
    -- Los disparadores restituyen el inventario de bebidas y presas al borrar los detalles.
    delete from public.detalle_pedido where pedido_id=v_id;
    update public.pedidos set cliente=v_cliente where id=v_id;
  end if;

  for v_item in select * from jsonb_to_recordset(p_items)
    as x(producto_id uuid,cantidad integer,personalizacion jsonb) order by producto_id
  loop
    select p.nombre,p.activo,c.activa,lower(trim(c.nombre))='snacks' as snack
      into v_producto from public.productos p join public.categorias c on c.id=p.categoria_id
      where p.id=v_item.producto_id for share of p,c;
    if not found or not v_producto.activo or not v_producto.activa then
      raise exception 'Producto o categoría no disponible.';
    end if;
    perform roly_private.validar_personalizacion_pollo(v_item.producto_id,v_item.cantidad,coalesce(v_item.personalizacion,'[]'::jsonb));
    if v_producto.snack then
      select cantidad into v_stock from public.stock_snacks
        where producto_id=v_item.producto_id and sucursal_id=v_turno.sucursal_id for update;
      if not found or v_stock<v_item.cantidad then raise exception 'Stock insuficiente para %.',v_producto.nombre; end if;
      update public.stock_snacks set cantidad=cantidad-v_item.cantidad
        where producto_id=v_item.producto_id and sucursal_id=v_turno.sucursal_id;
    end if;
    insert into public.detalle_pedido(pedido_id,producto_id,nombre_producto,cantidad,precio_unitario,descuenta_stock)
      values(v_id,v_item.producto_id,v_producto.nombre,v_item.cantidad,0,v_producto.snack);
    update public.detalle_pedido set personalizacion=coalesce(v_item.personalizacion,'[]'::jsonb)
      where pedido_id=v_id and producto_id=v_item.producto_id;
  end loop;
  return v_id;
end $$;
revoke all on function roly_private.guardar_consumo_interno(uuid,uuid,text,jsonb) from public,anon,authenticated;

create or replace function public.registrar_pedido_por_servicio(
  p_turno uuid, p_cliente text, p_items jsonb, p_pagos jsonb, p_tipo text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_tipo is null or p_tipo not in ('Mesa','Para llevar','Consumo interno') then raise exception 'Elige un tipo de pedido válido.'; end if;
  if p_tipo='Consumo interno' then
    if p_pagos is distinct from '[]'::jsonb then raise exception 'El consumo interno no admite pagos.'; end if;
    return roly_private.guardar_consumo_interno(p_turno,null,p_cliente,p_items);
  end if;
  v_id:=public.registrar_pedido(p_turno,p_cliente,p_items,p_pagos);
  update public.pedidos set tipo_servicio=p_tipo where id=v_id;
  return v_id;
end $$;

create or replace function public.editar_pedido_por_servicio(
  p_pedido uuid, p_cliente text, p_items jsonb, p_pagos jsonb, p_tipo text
) returns void language plpgsql security definer set search_path = '' as $$
declare v_turno uuid;
begin
  if p_tipo is null or p_tipo not in ('Mesa','Para llevar','Consumo interno') then raise exception 'Elige un tipo de pedido válido.'; end if;
  if p_tipo='Consumo interno' then
    if p_pagos is distinct from '[]'::jsonb then raise exception 'El consumo interno no admite pagos.'; end if;
    select turno_id into v_turno from public.pedidos where id=p_pedido;
    if not found then raise exception 'El pedido no existe.'; end if;
    perform roly_private.guardar_consumo_interno(v_turno,p_pedido,p_cliente,p_items);
    return;
  end if;
  if exists(select 1 from public.pedidos where id=p_pedido and tipo_servicio='Consumo interno') then
    raise exception 'Un consumo interno no se puede convertir en una venta.';
  end if;
  perform public.actualizar_pedido_cajero_mixto(p_pedido,p_cliente,p_items,p_pagos);
  update public.pedidos set tipo_servicio=p_tipo where id=p_pedido;
end $$;

revoke all on function public.registrar_pedido_por_servicio(uuid,text,jsonb,jsonb,text) from public,anon;
revoke all on function public.editar_pedido_por_servicio(uuid,text,jsonb,jsonb,text) from public,anon;
grant execute on function public.registrar_pedido_por_servicio(uuid,text,jsonb,jsonb,text) to authenticated;
grant execute on function public.editar_pedido_por_servicio(uuid,text,jsonb,jsonb,text) to authenticated;

create or replace view public.resumen_ventas with (security_invoker=true) as
  select sucursal_id,(created_at at time zone 'America/La_Paz')::date as fecha,count(*) as pedidos,sum(total) as total
  from public.pedidos where estado<>'Cancelado' and tipo_servicio is distinct from 'Consumo interno'
  group by sucursal_id,(created_at at time zone 'America/La_Paz')::date;

create or replace view public.resumen_productos with (security_invoker=true) as
  select p.sucursal_id,(p.created_at at time zone 'America/La_Paz')::date as fecha,d.producto_id,d.nombre_producto,sum(d.cantidad) as cantidad,sum(d.subtotal) as recaudado
  from public.detalle_pedido d join public.pedidos p on p.id=d.pedido_id
  where p.estado<>'Cancelado' and p.tipo_servicio is distinct from 'Consumo interno'
  group by p.sucursal_id,(p.created_at at time zone 'America/La_Paz')::date,d.producto_id,d.nombre_producto;

insert into public.roly_schema_version(version) values(46) on conflict do nothing;
notify pgrst,'reload schema';
commit;
