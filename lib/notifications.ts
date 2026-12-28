import type { BeverageAlert } from './beverage-alerts';

export type Notice = {
  id: string;
  version: string;
  category: string;
  title: string;
  body: string;
  branch?: string;
  beverage?: BeverageAlert;
};

// Solo se persisten identificadores y estados, nunca el texto de los comunicados.
type Receipt = { version: string; read: boolean; received: number };
export type Receipts = Record<string, Receipt>;

export function reconcileNotices(previous: Receipts, items: Notice[], now: number) {
  const receipts: Receipts = {};
  const fresh: Notice[] = [];
  for (const item of items) {
    const saved = previous[item.id];
    if (saved?.version === item.version) {
      receipts[item.id] = saved;
    } else {
      receipts[item.id] = { version: item.version, read: false, received: now };
      fresh.push(item);
    }
  }
  // Una alerta resuelta deja de estar registrada. Si vuelve a ocurrir, se avisa otra vez.
  return { receipts, fresh };
}

export function markRead(receipts: Receipts, item: Notice): Receipts {
  const saved = receipts[item.id];
  if (!saved || saved.version !== item.version || saved.read) return receipts;
  return { ...receipts, [item.id]: { ...saved, read: true } };
}

export function beverageNotice(row: BeverageAlert, branch: string): Notice {
  return {
    id: 'bebida-' + row.id, version: row.status + (row.name ? '' : '-sin-nombre'),
    category: 'Bebidas', title: `${row.name || 'Stock #' + row.id.slice(0, 8)} · ${row.status}`,
    body: `${branch} · Freezer: ${row.freezer} · Mínimo: ${row.minimum} · Almacén: ${row.warehouse}`,
    branch: row.branchId, beverage: row,
  };
}
