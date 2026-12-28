export type BeverageStockRow = {
  id: string;
  sucursal_id: string;
  cantidad_freezer: number;
  cantidad_almacen: number;
  minimo: number;
  producto: { nombre: string } | null;
};

export function beverageAlerts(rows: BeverageStockRow[]) {
  return rows.filter(row => row.cantidad_freezer <= row.minimo).map(row => {
    const { cantidad_freezer: freezer, cantidad_almacen: warehouse, minimo: minimum } = row;
    const status = freezer === 0
      ? (warehouse === 0 ? 'Agotada' : 'Sin unidades en freezer')
      : (freezer === minimum ? 'En el mínimo' : 'Por debajo del mínimo');
    return {
      id: row.id, branchId: row.sucursal_id, name: row.producto?.nombre.trim(),
      freezer, warehouse, minimum, status,
    };
  });
}

export type BeverageAlert = ReturnType<typeof beverageAlerts>[number];
