-- El número de cocina y cliente se repite. pedidos.numero e id siguen siendo únicos.
begin;

alter table public.turnos_caja
  add column if not exists ultimo_ticket smallint not null default 0
  check (ultimo_ticket between 0 and 99);

-- Los pedidos anteriores conservan el número original al reimprimirse.
alter table public.pedidos
  add column if not exists numero_ticket smallint
  check (numero_ticket between 1 and 99);

-- Si la caja ya estaba abierta, continuar desde el último número impreso
-- cuando aún esté en el rango. Si superó 99, el próximo pedido será el 1.
update public.turnos_caja as t
set ultimo_ticket = prev.ultimo
from (
  select turno_id, max(numero) as ultimo
  from public.pedidos
  where numero_ticket is null
  group by turno_id
  having max(numero) between 1 and 99
) as prev
where t.id = prev.turno_id and t.cierre is null and t.ultimo_ticket = 0;

create or replace function roly_private.asignar_ticket_turno()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- El UPDATE serializa ventas simultáneas de la misma caja y se revierte
  -- junto con el pedido si falla el registro de productos o pagos.
  update public.turnos_caja
     set ultimo_ticket = (ultimo_ticket % 99) + 1
   where id = new.turno_id and sucursal_id = new.sucursal_id and cierre is null
   returning ultimo_ticket into new.numero_ticket;
  if not found then
    raise exception 'El turno de caja no está abierto en esta sucursal.';
  end if;
  return new;
end $$;
revoke all on function roly_private.asignar_ticket_turno() from public, anon, authenticated;

drop trigger if exists pedidos_asignar_ticket_turno on public.pedidos;
create trigger pedidos_asignar_ticket_turno
before insert on public.pedidos
for each row execute function roly_private.asignar_ticket_turno();

insert into public.roly_schema_version(version) values(53) on conflict do nothing;
notify pgrst, 'reload schema';
commit;
