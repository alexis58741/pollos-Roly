import { customizationKey, ticketCustomizationLabel, type ChickenCustomization } from './chicken-customization.ts';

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

export function ticketChoiceLabels(choices: ChickenCustomization[]) {
  return groupChoices(choices).map(({ index, quantity }) => ticketCustomizationLabel(choices[index], quantity));
}

export function savePlate(lines: CartLine[], productId: string, choice: ChickenCustomization, editIndex: number | null = null): CartLine[] {
  const existing = lines.find(line => line.productId === productId);
  if (!existing) {
    return editIndex === null ? [...lines, { productId, quantity: 1, customizations: [choice] }] : lines;
  }
  const choices = existing.customizations ?? [];
  if (editIndex !== null && !choices[editIndex]) return lines;
  const customizations = editIndex === null
    ? [...choices, choice]
    : choices.map((current, index) => index === editIndex ? choice : current);
  return lines.map(line => line === existing
    ? { ...line, quantity: line.quantity + (editIndex === null ? 1 : 0), customizations }
    : line);
}

export function adjustCartLine(line: CartLine, amount: -1 | 1, key?: string): CartLine[] {
  const choices = line.customizations;
  if (!choices?.length) {
    if (key !== undefined) return [line];
    const quantity = line.quantity + amount;
    return quantity > 0 ? [{ ...line, quantity }] : [];
  }
  // Un plato personalizado solo se agrega al confirmar su selección.
  if (amount === 1) return [line];
  // Buscar de nuevo evita cambiar otra fila si hubo varios toques seguidos.
  let index = choices.length - 1;
  while (index >= 0 && customizationKey(choices[index]) !== key) index--;
  if (index === -1) return [line];
  const customizations = choices.slice();
  customizations.splice(index, 1);
  return customizations.length ? [{ ...line, quantity: customizations.length, customizations }] : [];
}
