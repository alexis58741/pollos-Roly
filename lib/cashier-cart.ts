import { customizationKey, type ChickenCustomization } from './chicken-customization.ts';

export type CartLine = { productId: string; quantity: number; customizations?: ChickenCustomization[] };

// La agrupación es solo visual. Caja y cocina conservan una configuración por unidad.
export function groupChoices(choices: ChickenCustomization[]) {
  const groups = new Map<string, { key: string; index: number; quantity: number }>();
  choices.forEach((choice, index) => {
    const key = customizationKey(choice);
    const group = groups.get(key);
    if (group) group.quantity++;
    else groups.set(key, { key, index, quantity: 1 });
  });
  return [...groups.values()];
}

export function adjustCartLine(line: CartLine, amount: -1 | 1, key?: string): CartLine[] {
  const choices = line.customizations;
  if (!choices?.length) {
    if (key !== undefined) return [line];
    const quantity = line.quantity + amount;
    return quantity > 0 ? [{ ...line, quantity }] : [];
  }
  // Buscar de nuevo evita cambiar otra fila si hubo varios toques seguidos.
  let index = choices.length - 1;
  while (index >= 0 && customizationKey(choices[index]) !== key) index--;
  if (index === -1) return [line];
  const customizations = choices.slice();
  if (amount === 1) customizations.splice(index, 0, choices[index]);
  else customizations.splice(index, 1);
  return customizations.length ? [{ ...line, quantity: customizations.length, customizations }] : [];
}
