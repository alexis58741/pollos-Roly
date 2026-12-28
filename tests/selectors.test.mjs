import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialData } from '../lib/data.ts';
import { beverageAlerts } from '../lib/beverage-alerts.ts';
import { beverageNotice, markRead, reconcileNotices } from '../lib/notifications.ts';
import { inventoryAlerts, matchesPeriod, matchingBranches } from '../lib/admin-selectors.ts';

test('fechas de ventas usan el día boliviano a ambos lados de medianoche UTC', () => {
  assert.equal(matchesPeriod('2026-10-29T02:00:00Z','2026-10-28','2026-10-28'), true);
  assert.equal(matchesPeriod('2026-10-28T02:00:00Z','2026-10-28','2026-10-28'), false);
  assert.equal(matchesPeriod('2026-10-28','2026-10-28','2026-10-28'), true);
});
test('un rango invertido no incluye registros ni fechas vacías', () => {
  assert.equal(matchesPeriod('2026-10-28','2026-10-29','2026-10-28'), false);
  assert.equal(matchesPeriod(undefined,'2026-10-29','2026-10-28'), false);
});
test('las alertas excluyen sucursales inactivas y snacks pausados', () => {
  const data = initialData();
  data.snackStocks = [{ id:'ss1', product:'p7', branch:'b1', quantity:0, minimum:5 }];
  assert.equal(inventoryAlerts(data).length, 3);
  data.products.find(p => p.id === 'p7').active = false;
  assert.equal(inventoryAlerts(data).length, 2);
  data.branches[0].active = false;
  assert.equal(inventoryAlerts(data).length, 0);
});
test('las alertas usan la presentación exacta y distinguen freezer vacío de stock agotado', () => {
  const stock = (id, nombre, freezer, warehouse) => ({
    id, sucursal_id: 'b1', cantidad_freezer: freezer, cantidad_almacen: warehouse,
    minimo: 2, producto: nombre ? { nombre } : null,
  });
  const alerts = beverageAlerts([
    stock('1', 'Coca-Cola 2 L', 0, 0), stock('2', 'Coca-Cola 600 ml', 0, 5),
    stock('3', 'Agua 1 L', 2, 3), stock('4', 'Soda 500 ml', 1, 0),
    stock('5', 'Soda 2 L', 3, 0), stock('6', null, 0, 0),
  ]);
  assert.deepEqual(alerts.map(a => [a.id, a.name, a.status, a.freezer, a.warehouse]), [
    ['1', 'Coca-Cola 2 L', 'Agotada', 0, 0],
    ['2', 'Coca-Cola 600 ml', 'Sin unidades en freezer', 0, 5],
    ['3', 'Agua 1 L', 'En el mínimo', 2, 3],
    ['4', 'Soda 500 ml', 'Por debajo del mínimo', 1, 0],
    ['6', undefined, 'Agotada', 0, 0],
  ]);
});
test('la vista previa no marca leído y abrir un aviso solo descuenta ese aviso, incluso al recargar', () => {
  const items = [
    { id: 'aviso-1', version: 'v1', title: 'Comunicado' },
    { id: 'stock-1', version: 'Sin stock', title: 'Papa' },
  ];
  const arrival = reconcileNotices({}, items, 100);
  assert.deepEqual(arrival.fresh, items);
  const polled = reconcileNotices(arrival.receipts, items, 3100);
  assert.deepEqual(polled.fresh, []);
  assert.equal(Object.values(polled.receipts).filter(r => !r.read).length, 2);
  const read = markRead(polled.receipts, items[0]);
  const saved = JSON.stringify(read);
  assert.equal(saved.includes('Comunicado'), false);
  const reload = reconcileNotices(JSON.parse(saved), items, 4000);
  assert.deepEqual(reload.fresh, []);
  assert.equal(reload.receipts['aviso-1'].read, true);
  assert.equal(reload.receipts['stock-1'].read, false);
  assert.equal(markRead(reload.receipts, items[0]), reload.receipts);
});

test('avisa de nuevo al agotarse y después de reponer, sin repetir cada consulta', () => {
  const drink = (freezer, warehouse) => beverageAlerts([{
    id: '1', producto: { nombre: 'Soda 2 L' }, sucursal_id: 'b1',
    cantidad_freezer: freezer, cantidad_almacen: warehouse, minimo: 2,
  }]).map(row => beverageNotice(row, 'Central'));
  const low = drink(2, 5);
  const first = reconcileNotices({}, low, 1);
  const read = markRead(first.receipts, low[0]);
  assert.deepEqual(reconcileNotices(read, drink(2, 6), 2).fresh, []);
  const empty = reconcileNotices(read, drink(0, 0), 3);
  assert.equal(empty.fresh[0].title, 'Soda 2 L · Agotada');
  assert.equal(empty.receipts['bebida-1'].read, false);
  assert.equal(markRead(empty.receipts, low[0]), empty.receipts);
  const restocked = reconcileNotices(empty.receipts, drink(5, 0), 4);
  assert.deepEqual(restocked.receipts, {});
  assert.deepEqual(reconcileNotices(restocked.receipts, low, 5).fresh, low);
});

test('las alertas respetan la sucursal seleccionada', () => {
  const data = initialData();
  data.branches.push({id:'b2',name:'Otra',active:true,address:'',phone:''});
  data.stock.push({id:'s2',branch:'b2',name:'Papa',quantity:0,minimum:1,unit:'kg'});
  assert.equal(inventoryAlerts(data,'b1').length, 2);
  assert.equal(inventoryAlerts(data,'b2').length, 1);
});
test('la lista de sucursales combina selección y búsqueda', () => {
  const data = initialData();
  data.branches.push({id:'b2',name:'Norte',active:true,address:'',phone:''});
  assert.equal(matchingBranches(data,'b1','').length, 1);
  assert.equal(matchingBranches(data,'b1','Norte').length, 0);
  assert.equal(matchingBranches(data,'all','norte')[0].id, 'b2');
});
