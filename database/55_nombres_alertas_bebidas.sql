-- Permite identificar una bebida pausada sin habilitarla para la venta.
begin;

create or replace function public.nombres_alertas_bebidas()
returns table(id uuid, nombre text)
language sql stable security definer set search_path = '' as $$
  select s.id, p.nombre
  from public.stock_bebidas s
  join public.productos p on p.id = s.producto_id
  where (select roly_private.es_cajero())
    and s.sucursal_id = (select roly_private.cajero_sucursal())
    and s.cantidad_freezer <= s.minimo;
$$;

revoke all on function public.nombres_alertas_bebidas() from public, anon;
grant execute on function public.nombres_alertas_bebidas() to authenticated;
insert into public.roly_schema_version(version) values(55) on conflict do nothing;
notify pgrst, 'reload schema';
commit;
