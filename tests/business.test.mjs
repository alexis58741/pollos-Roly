import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialData, hydrateData } from '../lib/data.ts';
import { cancelPurchase, cashSummary, registerPurchase } from '../lib/business.ts';
import { customizationLabel, ticketCustomizationLabel } from '../lib/chicken-customization.ts';
import { adjustCartLine, groupChoices, savePlate, ticketChoiceLabels } from '../lib/cashier-cart.ts';

test('el más no duplica la pierna y guardar agrega una contra sin cambiar el primer plato', () => {
  const leg = { pieces: ['Pierna'], preparation: 'Broaster', accompaniments: ['Papa'] };
  const thigh = { pieces: ['Contra'], preparation: 'Brasa', accompaniments: ['Arroz', 'Fideo'] };
  const [original] = savePlate([], 'eco16', leg);
  const [group] = groupChoices(original.customizations);
  assert.deepEqual(adjustCartLine(original, 1, group.key), [original]);
  const soda = { productId: 'soda', quantity: 1 };
  const added = savePlate([original, soda], 'eco16', thigh);
  assert.deepEqual(added, [{ productId: 'eco16', quantity: 2, customizations: [leg, thigh] }, soda]);
  assert.equal(groupChoices(added[0].customizations).length, 2);
  assert.deepEqual(original.customizations, [leg]);
  const edited = savePlate(added, 'eco16', thigh, 0);
  assert.equal(edited[0].quantity, 2);
  assert.deepEqual(edited[0].customizations, [thigh, thigh]);
  assert.deepEqual(added[0].customizations, [leg, thigh]);
});

test('guardar platos iguales los agrupa y el menos quita solo la combinación elegida', () => {
  const plate = piece => ({ pieces: [piece], preparation: 'Broaster', accompaniments: ['Arroz', 'Fideo', 'Papa'] });
  const leg = plate('Pierna'), thigh = plate('Contra');
  const original = { productId: 'eco16', quantity: 2, customizations: [leg, thigh] };
  const [a, b] = groupChoices(original.customizations);
  const [moreLegs] = savePlate([original], original.productId, leg);
  assert.deepEqual(moreLegs.customizations, [leg, thigh, leg]);
  const [both] = savePlate([moreLegs], original.productId, thigh);
  assert.deepEqual(groupChoices(both.customizations).map(g => g.quantity), [2, 2]);
  assert.equal(both.quantity * 16 + 17, 81);
  const [less] = adjustCartLine(both, -1, a.key);
  const [onlyThighs] = adjustCartLine(less, -1, a.key);
  assert.deepEqual(onlyThighs.customizations, [thigh, thigh]);
  assert.deepEqual(adjustCartLine(onlyThighs, -1, a.key), [onlyThighs]);
  const [last] = adjustCartLine(onlyThighs, -1, b.key);
  assert.deepEqual(adjustCartLine(last, -1, b.key), []);
  assert.deepEqual(original.customizations, [leg, thigh]);
});

test('agrupa presas y guarniciones en distinto orden, conserva repeticiones y separa preparaciones', () => {
  const leg = { piece: 'Pierna', preparation: 'Broaster' };
  const wing = { piece: 'Ala', preparation: 'Brasa' };
  const mixed = { cuts: [leg, wing], accompaniments: ['Papa', 'Arroz'] };
  const plates = [
    mixed, { ...mixed, cuts: [leg, leg] },
    { cuts: [wing, leg], accompaniments: ['Arroz', 'Papa'] },
    { ...mixed, accompaniments: ['Arroz'] },
    { ...mixed, cuts: [leg, { ...wing, preparation: 'Broaster' }] },
  ];
  const groups = groupChoices(plates);
  assert.deepEqual(groups.map(g => [g.index, g.quantity]), [[0, 2], [1, 1], [3, 1], [4, 1]]);
  assert.deepEqual(mixed, { cuts: [leg, wing], accompaniments: ['Papa', 'Arroz'] });
  for (const count of [4, 8]) {
    const choice = { ...mixed, cuts: Array(count).fill(leg) };
    const [updated] = savePlate([{ productId: 'pollo', quantity: 1, customizations: [choice] }], 'pollo', choice);
    assert.deepEqual(updated.customizations.map(c => c.cuts.length), [count, count]);
  }
});

test('productos sin presas mantienen su contador simple', () => {
  const item = { productId: 'soda', quantity: 1 };
  assert.deepEqual(adjustCartLine(item, 1), [{ ...item, quantity: 2 }]);
  assert.deepEqual(adjustCartLine(item, -1), []);
});

test('el ticket cuenta los económicos iguales y separa preparación, presa y guarniciones', () => {
  const full = { pieces: ['Contra'], preparation: 'Broaster', accompaniments: ['Arroz', 'Fideo', 'Papa'] };
  const potato = { ...full, accompaniments: ['Papa'] };
  const noodles = { ...full, accompaniments: ['Fideo'] };
  const breast = { cuts: [{ piece: 'Pechuga', preparation: 'Brasa' }], accompaniments: full.accompaniments };
  const choices = [
    full, potato, noodles, { ...full, preparation: 'Brasa' }, breast,
    { ...full, accompaniments: ['Papa', 'Arroz', 'Fideo'] }, noodles, potato, breast,
  ];
  const snapshot = structuredClone(choices);
  assert.deepEqual(ticketChoiceLabels(choices), [
    '2 Contras Broaster',
    '2 Contras Broaster · Sin arroz ni fideo',
    '2 Contras Broaster · Sin arroz ni papa',
    'Contra Spiedo',
    '2 Pechugas Spiedo',
  ]);
  assert.deepEqual(choices, snapshot);
  assert.deepEqual(ticketChoiceLabels([]), []);
});

test('el ticket cuenta platos completos sin mezclar cuartos de distinta composición', () => {
  const leg = { piece: 'Pierna', preparation: 'Broaster' };
  const wing = { piece: 'Ala', preparation: 'Brasa' };
  const quarter = { cuts: [leg, wing], accompaniments: [] };
  assert.deepEqual(ticketChoiceLabels([quarter, { ...quarter, cuts: [leg, leg] }, { ...quarter, cuts: [wing, leg] }]), [
    '2 × (Pierna Broaster + Ala Spiedo) · Sin guarniciones',
    'Pierna Broaster + Pierna Broaster · Sin guarniciones',
  ]);
});

test('cada unidad del ticket muestra las presas y solo las guarniciones que faltan', () => {
  const cuts = [{ piece: 'Pierna', preparation: 'Brasa' }, { piece: 'Ala', preparation: 'Broaster' }];
  const complete = { cuts, accompaniments: ['Papa', 'Arroz', 'Fideo'] };
  const partial = { cuts, accompaniments: ['Papa', 'Arroz'] };
  assert.deepEqual([complete, partial].map(choice => ticketCustomizationLabel(choice)), [
    'Pierna Spiedo + Ala Broaster',
    'Pierna Spiedo + Ala Broaster · Sin fideo',
  ]);
  assert.equal(customizationLabel(partial), 'Pierna Spiedo + Ala Broaster · Papa, Arroz');
});

test('la reimpresión de pedidos anteriores conserva sus presas y aclara las exclusiones', () => {
  const choice = { pieces: ['Contra', 'Contra'], preparation: 'Espiedo' };
  assert.equal(ticketCustomizationLabel({ ...choice, accompaniments: ['Fideo'] }), 'Contra Spiedo + Contra Spiedo · Sin arroz ni papa');
  assert.equal(ticketCustomizationLabel({ ...choice, accompaniments: [] }), 'Contra Spiedo + Contra Spiedo · Sin guarniciones');
});

test('actualiza datos anteriores sin borrar productos ni inventario', () => {
  const old = { products: [{ id: 'real', name: 'Mi producto' }], stock: [], employees: [], branches: [], orders: [], settings: { name: 'Roly' } };
  const migrated = hydrateData(JSON.stringify(old));
  assert.equal(migrated.products[0].name, 'Mi producto');
  assert.deepEqual(migrated.purchases, []);
  assert.equal(migrated.profile.name, 'Administrador');
});
test('compra y anulación conservan inventario sin doble aplicación', () => {
  const data = initialData();
  data.suppliers.push({ id: 's1', name: 'Proveedor', contact: '', phone: '', nit: '', active: true });
  const p = { id: 'c1', supplier: 's1', branch: 'b1', stock: 'i2', quantity: 5, unitCost: 10, date: '2026-10-27', notes: '', status: 'Registrada' };
  const next = registerPurchase(data, p);
  assert.equal(next.stock.find(s => s.id === 'i2').quantity, 13);
  assert.equal(data.stock.find(s => s.id === 'i2').quantity, 8);
  assert.throws(() => registerPurchase(next, p), /ya fue registrada/);
  const reversed = cancelPurchase(next, 'c1');
  assert.equal(reversed.stock.find(s => s.id === 'i2').quantity, 8);
  assert.throws(() => cancelPurchase(reversed, 'c1'), /ya está anulada/);
  next.stock.find(s => s.id === 'i2').quantity = 2;
  assert.throws(() => cancelPurchase(next, 'c1'), /stock actual/);
  assert.throws(() => registerPurchase(data, { ...p, branch: 'otra' }), /misma sucursal/);
});
test('arqueo excluye QR, cancelaciones, otras sucursales y ventas fuera del turno', () => {
  const data = initialData();
  data.orders = [
    { id: '1', branch: 'b1', payment: 'Efectivo', status: 'Entregado', total: 30, date: '2026-10-27T15:00:00Z' },
    { id: '2', branch: 'b1', payment: 'QR', status: 'Entregado', total: 100, date: '2026-10-27T15:00:00Z' },
    { id: '3', branch: 'b2', payment: 'Efectivo', status: 'Entregado', total: 100, date: '2026-10-27T15:00:00Z' },
    { id: '4', branch: 'b1', payment: 'Efectivo', status: 'Cancelado', total: 100, date: '2026-10-27T15:00:00Z' },
    { id: '5', branch: 'b1', payment: 'Efectivo', status: 'Entregado', total: 100, date: '2026-10-27T09:00:00Z' },
  ];
  data.cashMovements = [{ id: 'm1', shift: 't1', type: 'Egreso', amount: 10 }, { id: 'm2', shift: 't2', type: 'Ingreso', amount: 100 }];
  const summary = cashSummary(data, { id: 't1', branch: 'b1', opening: 50, openedAt: '2026-10-27T14:00:00Z', closedAt: '2026-10-27T16:00:00Z', counted: 69 });
  assert.equal(summary.expected, 70);
  assert.equal(summary.difference, -1);
});
