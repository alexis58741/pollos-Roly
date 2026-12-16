-- Aplicar después de 44_presas_pollo_entero_y_medio.sql.
-- El pollo entero admite ocho presas: dos de cada tipo.
begin;

do $$
begin
  if to_regprocedure('roly_private.presas_de_porcion(jsonb)') is null then
    raise exception 'Ejecuta primero 42_preparacion_por_presa.sql.';
  end if;
end $$;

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
  v_maximas integer;
  v_entero boolean;
  v_permitidas text[];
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
  v_permitidas:=case v_producto.tipo_presas
    when 'leg_thigh' then array['Pierna','Contra']
    when 'breast_wing' then array['Pechuga','Ala']
    else array['Pechuga','Pierna','Ala','Contra']
  end;
  v_requeridas:=1;
  v_maximas:=1;
  v_entero:=v_producto.nombre ~* '^[[:space:]]*(pollo[[:space:]]+entero|entero[[:space:]]+pollo)\y';
  if v_producto.nombre ~* '^[[:space:]]*(1[[:space:]]*/[[:space:]]*4|cuarto)\y' then
    case
      when v_producto.nombre ~* '\mmixto\M' then
        v_permitidas:=array['Pechuga','Pierna','Ala','Contra'];
      when v_producto.nombre ~* '\m(pierna|contra)\M' then
        v_permitidas:=array['Pierna','Contra'];
      when v_producto.nombre ~* '\mala\M' then
        v_permitidas:=array['Pechuga','Ala'];
      when v_producto.nombre ~* '\m(pecho|pechuga|pechera)\M' then
        v_permitidas:=array['Pechuga'];
      else null;
    end case;
    v_requeridas:=least(2,cardinality(v_permitidas));
    v_maximas:=v_requeridas;
  elsif v_entero then
    v_permitidas:=array['Pechuga','Pierna','Ala','Contra'];
    v_requeridas:=8;
    v_maximas:=8;
  elsif v_producto.nombre ~* '^[[:space:]]*(pollo[[:space:]]+medio|medio[[:space:]]+pollo|1[[:space:]]*/[[:space:]]*2[[:space:]]*pollo)\y' then
    v_permitidas:=array['Pechuga','Pierna','Ala','Contra'];
    v_maximas:=cardinality(v_permitidas);
  end if;

  for v_porcion in select value from jsonb_array_elements(p_personalizacion) loop
    if jsonb_typeof(v_porcion)<>'object' then raise exception 'Una personalización no es válida.'; end if;
    if (v_porcion ? 'cuts' and jsonb_typeof(v_porcion->'cuts')<>'array')
       or (v_porcion ? 'pieces' and jsonb_typeof(v_porcion->'pieces')<>'array') then
      raise exception 'Las presas de la porción deben ser una lista.';
    end if;
    select count(*), count(distinct presa) into v_cantidad,v_distintas
    from roly_private.presas_de_porcion(v_porcion);
    -- Conserva las porciones históricas en el formato anterior.
    -- Los enteros antiguos se guardaron con una a cuatro presas distintas.
    if v_entero then
      if v_cantidad=8 then
        if exists (
          select presa from roly_private.presas_de_porcion(v_porcion)
          group by presa having count(*)<>2
        ) then raise exception 'Selecciona dos presas de cada tipo.'; end if;
      elsif v_cantidad not between 1 and 4 or v_distintas<>v_cantidad then
        raise exception 'Un pollo entero lleva dos presas de cada tipo.';
      end if;
    elsif v_cantidad < 1 or
       (v_porcion ? 'cuts' and v_cantidad not between v_requeridas and v_maximas) or
       (not (v_porcion ? 'cuts') and v_cantidad > greatest(2,v_maximas)) then
      raise exception 'Selecciona la cantidad de presas que corresponde al plato.';
    end if;
    if not v_entero and v_distintas<>v_cantidad then raise exception 'Selecciona presas diferentes.'; end if;

    for v_presa in select * from roly_private.presas_de_porcion(v_porcion) loop
      if v_presa.presa not in ('Pechuga','Ala','Pierna','Contra') then raise exception 'Selecciona una presa válida.'; end if;
      if v_presa.presa <> all(v_permitidas) then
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

insert into public.roly_schema_version(version) values(45) on conflict do nothing;
notify pgrst,'reload schema';
commit;
