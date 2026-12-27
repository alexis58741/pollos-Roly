-- Ejecutar después de 11_cajero.sql. No cambia los datos del negocio.
begin;

-- El script de caja dejó solo SELECT en configuracion. La política roly_admin
-- permite editar a administradores activos. Esta restricción evita que otra
-- política permisiva habilite la edición para un cajero.
alter table public.configuracion enable row level security;
drop policy if exists roly_editar_negocio_solo_admin on public.configuracion;
create policy roly_editar_negocio_solo_admin on public.configuracion
  as restrictive for update to authenticated
  using (id = 1 and (select roly_private.es_admin()))
  with check (id = 1 and (select roly_private.es_admin()));

grant update (nombre, telefono, direccion, mensaje_ticket)
  on public.configuracion to authenticated;

insert into public.roly_schema_version(version) values(54) on conflict do nothing;
notify pgrst, 'reload schema';
commit;
