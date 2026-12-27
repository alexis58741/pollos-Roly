-- Para instalaciones que ya ejecutaron el script 51.
-- Solo actualiza la función. No establece ni elimina la contraseña existente.
begin;

do $$
begin
  if to_regprocedure('public.configurar_clave_resumen(text,text)') is null
     or to_regclass('roly_private.intentos_resumen') is null then
    raise exception 'Ejecutá primero el script 51 del resumen del turno.';
  end if;
end $$;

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

insert into public.roly_schema_version(version) values(52) on conflict do nothing;
notify pgrst, 'reload schema';
commit;
