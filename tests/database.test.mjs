import { PGlite } from './sql-runtime/node_modules/@electric-sql/pglite/dist/index.js';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const db = new PGlite();
const scalar = async sql => Object.values((await db.query(sql)).rows[0])[0];
const admin = '10000000-0000-0000-0000-000000000001';
const other = '10000000-0000-0000-0000-000000000002';
await db.exec(`create role anon; create role authenticated; create schema auth;
create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to authenticated,anon;`);
try {
  const schema = await readFile(new URL('../database/01_pollos_roly.sql', import.meta.url), 'utf8');
  await db.exec(schema);
  await db.exec(schema);
  // Storage simulado: permite comprobar SQL/RLS, sin simular el servicio de archivos.
  await db.exec(`create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated,anon;
    grant select,insert,delete on storage.objects to authenticated,anon;`);
  const productMigration = await readFile(new URL('../database/03_productos_pollos.sql', import.meta.url), 'utf8');
  await db.exec(productMigration); await db.exec(productMigration);
  const purchaseMigration = await readFile(new URL('../database/04_compras_multiples.sql', import.meta.url), 'utf8');
  await db.exec(purchaseMigration); await db.exec(purchaseMigration);
  console.log('OK · esquema completo ejecutable y repetible');
  await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values('${admin}','admin@example.test','{}'),('${other}','other@example.test','{"rol":"Administrador","activo":true}');`);
  assert.equal(await scalar(`select activo from public.perfiles where id='${other}'`), false);
  assert.equal(await scalar(`select rol from public.perfiles where id='${other}'`), 'Cajero');
  const bootstrap = (await readFile(new URL('../database/02_primer_administrador.sql', import.meta.url), 'utf8')).replace(/v_correo text := '[^']*'/, "v_correo text := 'admin@example.test'");
  await db.exec(bootstrap);
  await db.exec(bootstrap);
  assert.equal(await scalar(`select rol from public.perfiles where id='${admin}'`), 'Administrador');
  const branch = await scalar(`insert into public.sucursales(nombre) values('Central') returning id`);
  const supplier = await scalar(`insert into public.proveedores(nombre) values('Proveedor') returning id`);
  const stock = await scalar(`insert into public.insumos(nombre,sucursal_id,cantidad,minimo,unidad) values('Papa','${branch}',10,2,'kg') returning id`);
  const product = await scalar(`insert into public.productos(nombre,categoria_id,precio) select 'Hamburguesa',id,20 from public.categorias where nombre='Snacks' returning id`);
  await db.exec(`insert into public.stock_snacks(producto_id,sucursal_id,cantidad,minimo) values('${product}','${branch}',5,2);`);
  await db.exec(`set role authenticated; set request.jwt.claim.sub='${other}';`);
  await assert.rejects(db.query(`insert into storage.objects(bucket_id,name) values('productos','10000000-0000-0000-0000-000000000099/10000000-0000-0000-0000-000000000098.jpg')`), /row-level security/);
  assert.equal(await scalar('select count(*) from public.sucursales'), 0);
  assert.equal(await scalar('select count(*) from public.perfiles'), 1);
  await assert.rejects(db.query(`select public.abrir_turno('${branch}',100)`), /administrador activo/);
  const forbiddenUpdate = await db.query(`update public.perfiles set rol='Administrador',activo=true where id='${other}' returning id`);
  assert.equal(forbiddenUpdate.rows.length, 0);
  assert.equal(await scalar(`select rol from public.perfiles where id='${other}'`), 'Cajero');
  console.log('OK · metadata no eleva roles; usuario inactivo no accede ni se promueve');
  await db.exec(`set request.jwt.claim.sub='${admin}';`);
  assert.equal(await scalar('select count(*) from public.sucursales'), 1);
  const purchase = await scalar(`select public.registrar_compra('${supplier}','${stock}',5,10,current_date)`);
  assert.equal(Number(await scalar(`select cantidad from public.insumos where id='${stock}'`)), 15);
  await db.exec(`select public.anular_compra('${purchase}')`);
  assert.equal(Number(await scalar(`select cantidad from public.insumos where id='${stock}'`)), 10);
  await assert.rejects(db.query(`select public.anular_compra('${purchase}')`), /ya anulada/);
  await assert.rejects(db.query(`select public.registrar_compra('${supplier}','${stock}',-1,10,current_date)`), /positivos/);
  console.log('OK · compra incrementa stock; anulación revierte una sola vez');
  await db.exec('begin');
  const rejectPurchase = async (sql, pattern) => {
    await db.exec('savepoint compra_invalida');
    await assert.rejects(db.query(sql), pattern);
    await db.exec('rollback to savepoint compra_invalida; release savepoint compra_invalida');
  };
  const document = '20000000-0000-0000-0000-000000000001';
  const batchItems = JSON.stringify([{ insumo_id: stock, nombre:'Papa', unidad:'kg', cantidad:3.5, costo_unitario:2.25 }, { insumo_id:null,nombre:'Escoba',unidad:'unidades',cantidad:2,costo_unitario:8 }, { insumo_id:stock,nombre:'Papa',unidad:'kg',cantidad:.25,costo_unitario:2.25 }]);
  const batchCall = `select public.registrar_compra_multiple('${document}','${branch}',null,'001-492',current_date,'Reabastecimiento','${batchItems}')`;
  assert.equal(await scalar(batchCall),document);
  assert.equal(Number(await scalar(`select cantidad from public.insumos where id='${stock}'`)),13.75);
  assert.equal(Number(await scalar(`select cantidad from public.insumos where nombre='Escoba'`)),2);
  assert.equal(Number(await scalar(`select sum(total) from public.compras where documento_id='${document}'`)),24.44);
  assert.equal(Number(await scalar(`select count(*) from public.compras where documento_id='${document}' and proveedor_id is null and comprobante='001-492'`)),3);
  await rejectPurchase(batchCall,/ya fue registrada/);
  assert.equal(Number(await scalar(`select cantidad from public.insumos where id='${stock}'`)),13.75);
  const badDocument = '20000000-0000-0000-0000-000000000002';
  const badItems = JSON.stringify([{insumo_id:null,nombre:'A prueba rollback',unidad:'kg',cantidad:1,costo_unitario:1},{insumo_id:'ffffffff-ffff-ffff-ffff-ffffffffffff',nombre:'No existe',unidad:'kg',cantidad:1,costo_unitario:1}]);
  await rejectPurchase(`select public.registrar_compra_multiple('${badDocument}','${branch}',null,'',current_date,'','${badItems}')`,/no pertenece/);
  assert.equal(Number(await scalar(`select count(*) from public.insumos where nombre='A prueba rollback'`)),0);
  assert.equal(Number(await scalar(`select count(*) from public.compras where documento_id='${badDocument}'`)),0);
  const wrongUnit = JSON.stringify([{insumo_id:null,nombre:'Papa',unidad:'unidades',cantidad:1,costo_unitario:1}]);
  await rejectPurchase(`select public.registrar_compra_multiple('${badDocument}','${branch}',null,'',current_date,'','${wrongUnit}')`,/La unidad/);
  const otherBranch = await scalar(`insert into public.sucursales(nombre) values('Otra sucursal') returning id`);
  await rejectPurchase(`select public.registrar_compra_multiple('${badDocument}','${otherBranch}',null,'',current_date,'','${batchItems}')`,/no pertenece/);
  await db.exec(`update public.sucursales set activa=false where id='${otherBranch}'`);
  await rejectPurchase(`select public.registrar_compra_multiple('${badDocument}','${otherBranch}',null,'',current_date,'','${batchItems}')`,/inactiva/);
  const batchLine = await scalar(`select id from public.compras where documento_id='${document}' limit 1`);
  await db.exec(`update public.insumos set cantidad=0 where id='${stock}'`);
  await rejectPurchase(`select public.anular_compra('${batchLine}')`,/Stock insuficiente/);
  assert.equal(Number(await scalar(`select cantidad from public.insumos where nombre='Escoba'`)),2);
  assert.equal(Number(await scalar(`select count(*) from public.compras where documento_id='${document}' and estado='Registrada'`)),3);
  await db.exec(`update public.insumos set cantidad=13.75 where id='${stock}'; select public.anular_compra('${batchLine}');`);
  assert.equal(Number(await scalar(`select cantidad from public.insumos where id='${stock}'`)),10);
  assert.equal(Number(await scalar(`select cantidad from public.insumos where nombre='Escoba'`)),0);
  assert.equal(Number(await scalar(`select count(*) from public.compras where documento_id='${document}' and estado='Anulada'`)),3);
  await rejectPurchase(`select public.anular_compra('${batchLine}')`,/ya anulada/);
  await db.exec('rollback');
  console.log('OK · compras múltiples: proveedor opcional, alta de insumos, redondeo, reintentos y anulación atómicos');
  const shift = await scalar(`select public.abrir_turno('${branch}',100)`);
  await db.exec('begin');
  const chicken = await scalar(`insert into public.productos(nombre,categoria_id,precio,precio_oferta,en_oferta,descripcion,orden,requiere_seleccion,tipo_presas) select 'Económico',id,16,14,true,'Pierna o contra',2,true,'leg_thigh' from public.categorias where nombre='Pollos' returning id`);
  const chickenOrder = await scalar(`select public.registrar_pedido('${shift}','Prueba oferta','[{"producto_id":"${chicken}","cantidad":1}]','[{"metodo":"QR","monto":14}]')`);
  assert.equal(Number(await scalar(`select total from public.pedidos where id='${chickenOrder}'`)),14);
  assert.equal(Number(await scalar(`select precio_unitario from public.detalle_pedido where pedido_id='${chickenOrder}'`)),14);
  await db.exec(`update public.productos set precio=19 where id='${chicken}'`);
  assert.equal(await scalar(`select tipo_presas from public.productos where id='${chicken}'`),'leg_thigh');
  // Cada error de restricción usa su propio savepoint para no abortar la transacción de prueba.
  for (const change of ['precio_oferta=19','orden=0',"tipo_presas='invalida'", "foto_path='externa/foto.jpg'"]) {
    await db.exec('savepoint restriccion_producto');
    await assert.rejects(db.query(`update public.productos set ${change} where id='${chicken}'`), /check constraint/);
    await db.exec('rollback to savepoint restriccion_producto');
  }
  await db.exec(`insert into storage.objects(bucket_id,name) values('productos','${chicken}/10000000-0000-0000-0000-000000000098.jpg')`);
  assert.equal(Number(await scalar('select count(*) from storage.objects')),1);
  await db.exec('rollback');
  console.log('OK · Pollos: oferta aplicada al pedido, presas independientes, restricciones y RLS de fotos');
  await assert.rejects(db.query(`select public.abrir_turno('${branch}',0)`), /duplicate key/);
  await db.exec(`select public.registrar_movimiento_caja('${shift}','Egreso',10,'Retiro')`);
  await assert.rejects(db.query(`select public.registrar_movimiento_caja('${shift}','Egreso',1000,'Inválido')`), /insuficiente/);
  const order = await scalar(`select public.registrar_pedido('${shift}','Cliente','[{"producto_id":"${product}","cantidad":2}]','[{"metodo":"Efectivo","monto":25},{"metodo":"QR","monto":15}]')`);
  assert.equal(Number(await scalar(`select cantidad from public.stock_snacks where producto_id='${product}'`)), 3);
  assert.equal(Number(await scalar('select sum(total) from public.resumen_ventas')), 40);
  assert.equal(Number(await scalar('select sum(total) from public.resumen_pagos')), 40);
  await assert.rejects(db.query(`select public.registrar_pedido('${shift}','Inválido','[{"producto_id":"${product}","cantidad":1}]','[{"metodo":"QR","monto":1}]')`), /exactamente/);
  await assert.rejects(db.query(`select public.registrar_pedido('${shift}','Inválido','[{"producto_id":"${product}","cantidad":10}]','[{"metodo":"QR","monto":200}]')`), /Stock insuficiente/);
  assert.equal(Number(await scalar('select count(*) from public.pedidos')), 1);
  await db.exec(`select public.cambiar_estado_pedido('${order}','Cancelado')`);
  assert.equal(Number(await scalar(`select cantidad from public.stock_snacks where producto_id='${product}'`)), 5);
  await assert.rejects(db.query(`select public.cambiar_estado_pedido('${order}','Entregado')`), /cancelado/);
  const order2 = await scalar(`select public.registrar_pedido('${shift}','Cliente','[{"producto_id":"${product}","cantidad":1}]','[{"metodo":"Efectivo","monto":20}]')`);
  await db.exec(`select public.cerrar_turno('${shift}',109)`);
  assert.equal(Number(await scalar(`select efectivo_esperado from public.turnos_caja where id='${shift}'`)), 110);
  assert.equal(Number(await scalar(`select diferencia from public.turnos_caja where id='${shift}'`)), -1);
  await assert.rejects(db.query(`select public.cambiar_estado_pedido('${order2}','Cancelado')`), /turno cerrado/);
  await assert.rejects(db.query(`select public.registrar_movimiento_caja('${shift}','Ingreso',10,'Inválido')`), /cerrado/);
  await assert.rejects(db.query(`select public.cerrar_turno('${shift}',100)`), /cerrado/);
  console.log('OK · turno único, pagos mixtos, stock transaccional, cancelación y cierre inmutable');
  const employee = await scalar(`insert into public.personal_operativo(nombre,rol,sucursal_id) values('Cocinero','Cocinero','${branch}') returning id`);
  const pay = await scalar(`insert into public.pagos_personal(personal_id,sucursal_id,monto,concepto,periodo,metodo,estado) values('${employee}','${branch}',200,'Anticipo','2026-10-01','Efectivo','Pagado') returning id`);
  await assert.rejects(db.query(`update public.pagos_personal set monto=100 where id='${pay}'`), /inmutable/);
  await assert.rejects(db.query(`delete from public.compras where id='${purchase}'`), /permission denied/);
  await assert.rejects(db.query(`update public.pedidos set total=1 where id='${order2}'`), /permission denied/);
  // Resto de módulos: restricciones, edición y protección de movimientos.
  const branch2 = await scalar(`insert into public.sucursales(nombre,activa) values('Cerrada',false) returning id`);
  await assert.rejects(db.query(`select public.abrir_turno('${branch2}',0)`), /inactiva/);
  await assert.rejects(db.query(`insert into public.productos(nombre,categoria_id,precio) select 'Inválido',id,-1 from public.categorias limit 1`), /check constraint/);
  await assert.rejects(db.query(`insert into public.insumos(nombre,sucursal_id,cantidad,minimo,unidad) values(' PAPA ','${branch}',1,0,'kg')`), /duplicate key/);
  await assert.rejects(db.query(`insert into public.stock_snacks(producto_id,sucursal_id,cantidad,minimo) values('${product}','${branch}',1,0)`), /duplicate key/);
  const nonSnack = await scalar(`insert into public.productos(nombre,categoria_id,precio) select 'Pollo',id,30 from public.categorias where nombre='Pollos' returning id`);
  await assert.rejects(db.query(`insert into public.stock_snacks(producto_id,sucursal_id,cantidad,minimo) values('${nonSnack}','${branch}',1,0)`), /categoría Snacks/);
  const notice = await scalar(`insert into public.comunicados(titulo,mensaje,prioridad) values('Aviso','Mensaje de prueba','Urgente') returning id`);
  await db.exec(`update public.comunicados set publicado=false where id='${notice}'`);
  assert.equal(await scalar(`select publicado from public.comunicados where id='${notice}'`), false);
  const pendingPay = await scalar(`insert into public.pagos_personal(personal_id,sucursal_id,monto,concepto,periodo,metodo) values('${employee}','${branch2}',10,'Pendiente','2026-10-01','QR') returning id`);
  assert.equal(await scalar(`select sucursal_id from public.pagos_personal where id='${pendingPay}'`), branch);
  await db.exec(`update public.pagos_personal set monto=15,estado='Pagado' where id='${pendingPay}'`);
  await assert.rejects(db.query(`update public.pagos_personal set estado='Pendiente' where id='${pendingPay}'`), /inmutable/);
  const movement = await scalar(`insert into public.movimientos_financieros(tipo,sucursal_id,monto,categoria,descripcion,metodo) values('Ingreso','${branch}',1,'Prueba','Movimiento','QR') returning id`);
  await assert.rejects(db.query(`update public.movimientos_financieros set monto=2 where id='${movement}'`), /permission denied/);
  await assert.rejects(db.query(`delete from public.movimientos_financieros where id='${movement}'`), /permission denied/);
  await db.exec(`select public.actualizar_mi_perfil('Admin','Apellido','123','contact@example.test')`);
  assert.equal(await scalar(`select rol from public.perfiles where id='${admin}'`), 'Administrador');
  await db.exec(`update public.configuracion set nombre='Pollos Roly Prueba' where id=1`);
  assert.equal(await scalar('select nombre from public.configuracion'), 'Pollos Roly Prueba');
  console.log('OK · sucursales, menú, insumos, snacks, avisos, nómina, finanzas, perfil y configuración');
  // También se bloquea a usuarios activos con otros roles, no solo a inactivos.
  for (const role of ['Cajero','Supervisor']) {
    await db.exec(`update public.perfiles set activo=true,rol='${role}' where id='${other}'; set request.jwt.claim.sub='${other}';`);
    for (const table of ['sucursales','productos','insumos','stock_snacks','proveedores','compras','pedidos','turnos_caja','pagos_personal','movimientos_financieros','comunicados','configuracion','resumen_ventas','resumen_productos','resumen_pagos']) assert.equal(Number(await scalar(`select count(*) from public.${table}`)), 0);
    await assert.rejects(db.query(`select public.abrir_turno('${branch}',0)`), /administrador activo/);
    await assert.rejects(db.query(`select public.registrar_compra_multiple('${document}','${branch}',null,'',current_date,'','[]')`), /administrador activo/);
    await db.exec(`set request.jwt.claim.sub='${admin}';`);
  }
  console.log('OK · RLS de todos los módulos para Cajero y Supervisor activos');
  await db.exec('reset role; set role anon;');
  await assert.rejects(db.query('select * from public.sucursales'), /permission denied/);
  await assert.rejects(db.query(`select public.abrir_turno('${branch}',1)`), /permission denied/);
  console.log('OK · pagos realizados protegidos; sin escrituras directas financieras ni acceso anónimo');
  await db.exec('reset role;');
  for (const filename of ['11_cajero.sql','12_cajero_pedidos.sql','13_cajero_pagos_mixtos.sql','14_personalizacion_pollo.sql']) {
    const migration = await readFile(new URL(`../database/${filename}`, import.meta.url), 'utf8');
    await db.exec(migration);
  }
  const beverageMigration = await readFile(new URL('../database/15_inventario_bebidas.sql', import.meta.url), 'utf8');
  await db.exec(beverageMigration);
  await db.exec(beverageMigration);
  await db.exec(`set request.jwt.claim.sub='${admin}';`);
  const beverage = await scalar(`insert into public.productos(nombre,categoria_id,precio) select 'Soda prueba',id,5 from public.categorias where nombre='Bebidas' returning id`);
  await db.exec(`insert into public.stock_bebidas(producto_id,sucursal_id,cantidad_freezer,cantidad_almacen,minimo) values('${beverage}','${branch}',2,3,1);`);
  const beverageShift = await scalar(`select public.abrir_turno('${branch}',0)`);
  const beverageOrder = await scalar(`select public.registrar_pedido('${beverageShift}','Prueba bebidas','[{"producto_id":"${beverage}","cantidad":3}]','[{"metodo":"Efectivo","monto":15}]')`);
  assert.equal(Number(await scalar(`select cantidad_freezer from public.stock_bebidas where producto_id='${beverage}'`)), 0);
  assert.equal(Number(await scalar(`select cantidad_almacen from public.stock_bebidas where producto_id='${beverage}'`)), 2);
  await assert.rejects(db.query(`select public.registrar_pedido('${beverageShift}','Sin stock','[{"producto_id":"${beverage}","cantidad":3}]','[{"metodo":"Efectivo","monto":15}]')`), /Stock insuficiente/);
  await db.exec(`select public.cambiar_estado_pedido('${beverageOrder}','Cancelado');`);
  assert.equal(Number(await scalar(`select cantidad_freezer from public.stock_bebidas where producto_id='${beverage}'`)), 2);
  assert.equal(Number(await scalar(`select cantidad_almacen from public.stock_bebidas where producto_id='${beverage}'`)), 3);
  assert.equal(Number(await scalar(`select count(*) from public.alertas_stock where tipo='Bebida' and referencia_id=(select id from public.stock_bebidas where producto_id='${beverage}')`)), 0);
  console.log('OK · bebidas: migración repetible, descuento freezer/almacén, límite de stock, anulación y alertas');
  const completionMigration = await readFile(new URL('../database/16_pedidos_completados.sql', import.meta.url), 'utf8');
  await db.exec(completionMigration);
  await db.exec(completionMigration);
  const completedOrder = await scalar(`select public.registrar_pedido('${beverageShift}','Prueba completado','[{"producto_id":"${beverage}","cantidad":1}]','[{"metodo":"Efectivo","monto":5}]')`);
  assert.equal(await scalar(`select estado from public.pedidos where id='${completedOrder}'`), 'Entregado');
  console.log('OK · pedidos nuevos quedan completados automáticamente');
  // PGlite no trae Vault. Solo simulamos su interfaz, permisos y datos de prueba.
  await db.exec(`
    create schema vault;
    create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text);
    create view vault.decrypted_secrets as select id, name, secret as decrypted_secret from vault.secrets;
    create function vault.create_secret(text,text) returns uuid language sql as $$
      insert into vault.secrets(secret,name) values($1,$2) returning id $$;
    create function vault.update_secret(uuid,text) returns void language sql as $$
      update vault.secrets set secret=$2 where id=$1 $$;
    alter table public.pedidos add column tipo_servicio text;
    alter table public.pedidos drop constraint pedidos_total_check;
    update public.perfiles set activo=true, rol='Cajero', sucursal_id='${branch}' where id='${other}';
  `);
  const summaryMigration = (await readFile(new URL('../database/51_resumen_turno_protegido.sql', import.meta.url), 'utf8'))
    .replace('create extension if not exists supabase_vault with schema vault;', '');
  await db.exec(summaryMigration);
  await db.exec(summaryMigration);
  const myShift = await scalar(`insert into public.turnos_caja(sucursal_id,cajero_id,fondo_inicial) values('${branch}','${other}',0) returning id`);
  const asUser = id => db.exec(`set role authenticated; set request.jwt.claim.sub='${id}'`);
  const configure = (action, value = null) => db.query('select public.configurar_clave_resumen($1,$2) as result', [action, value]).then(r => r.rows[0].result);
  const summary = (key, shift = myShift) => db.query('select public.consultar_resumen_turno($1,$2) as result', [shift, key]).then(r => r.rows[0].result);
  await asUser(other);
  assert.match((await summary('prueba')).error, /Administración/);
  for (const action of ['estado', 'ver', 'guardar', 'eliminar']) await assert.rejects(configure(action, 'prueba'), /administrador activo/);
  await asUser(admin);
  assert.deepEqual(await configure('guardar', 'prueba'), { configured: true });
  assert.deepEqual(await configure('estado'), { configured: true });
  assert.equal((await configure('ver')).password, 'prueba');
  await asUser(other);
  await assert.rejects(summary('prueba', beverageShift), /turno propio/);
  await assert.rejects(db.query('select * from vault.decrypted_secrets'), /permission denied/);
  assert.deepEqual(await summary('prueba'), { completed: 0, cancelled: 0, total: 0, soldProducts: [] });
  for (let i = 0; i < 5; i++) assert.match((await summary('incorrecta')).error, /incorrecta/);
  assert.match((await summary('prueba')).error, /minuto/);
  await asUser(admin);
  await configure('guardar', 'cambio');
  assert.equal((await configure('ver')).password, 'cambio');
  await db.exec(`reset role;
    update public.stock_bebidas set cantidad_freezer=40 where producto_id='${beverage}' and sucursal_id='${branch}';
    with ventas as (
      insert into public.pedidos(sucursal_id,turno_id,cliente,estado,total,creado_por,tipo_servicio)
      select '${branch}','${myShift}', 'Producto ' || i, 'Entregado',
        case when i=15 then 0 else 10 end, '${other}', case when i=15 then 'Consumo interno' else 'Mesa' end
      from generate_series(1,15) i returning id,cliente
    )
    insert into public.detalle_pedido(pedido_id,producto_id,nombre_producto,cantidad,precio_unitario)
    select id,'${beverage}',cliente,2,5 from ventas;
    update public.pedidos set estado='Cancelado' where turno_id='${myShift}' and cliente='Producto 14';`);
  await asUser(other);
  assert.match((await summary('prueba')).error, /incorrecta/);
  const report = await summary('cambio');
  assert.deepEqual([report.completed, report.cancelled, report.total], [14, 1, 130]);
  assert.equal(report.soldProducts.length, 13);
  assert.ok(report.soldProducts.every(p => p.quantity === 2 && p.subtotal === 10 && !['Producto 14','Producto 15'].includes(p.name)));
  await asUser(admin);
  assert.deepEqual(await configure('eliminar'), { configured: false });
  await asUser(other);
  assert.match((await summary('cambio')).error, /Administración/);
  await db.exec('reset role; set role anon;');
  await assert.rejects(configure('ver'), /permission denied/);
  await assert.rejects(summary('cambio'), /permission denied/);
  console.log('OK · resumen del turno, permisos, gestión de contraseña, límite de intentos y todos los platos');
  console.log('Todas las pruebas SQL pasaron (PostgreSQL embebido con auth simulado).');
} finally { await db.close(); }
