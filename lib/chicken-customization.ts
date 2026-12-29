export type ChickenPiece = 'Pechuga' | 'Ala' | 'Pierna' | 'Contra';
export type ChickenPreparation = 'Broaster' | 'Brasa';
type LegacyPreparation = ChickenPreparation | 'Espiedo' | 'A la plancha';
export type ChickenCut = { piece: ChickenPiece; preparation: ChickenPreparation };
export const chickenAccompaniments = ['Arroz', 'Fideo', 'Papa'] as const;
export type ChickenCustomization = {
  accompaniments: (typeof chickenAccompaniments)[number][];
} & (
  | { cuts: ChickenCut[] }
  | { piece?: ChickenPiece; pieces?: ChickenPiece[]; preparation: LegacyPreparation }
);

export const chickenPreparations = ['Broaster', 'Brasa'] as const;

// Supabase usa Brasa para pedidos nuevos y Espiedo para pedidos anteriores.
export function preparationLabel(preparation: LegacyPreparation) {
  return preparation === 'Brasa' || preparation === 'Espiedo' ? 'Spiedo' : preparation;
}

type ChickenPieceType = 'leg_thigh' | 'breast_wing' | 'all';
const quarterPrefix = /^\s*(?:1\s*\/\s*4|cuarto)\b/i;
const wholeChicken = /^\s*(?:pollo\s+entero|entero\s+pollo)\b/i;
const halfChicken = /^\s*(?:pollo\s+medio|medio\s+pollo|1\s*\/\s*2\s*pollo)\b/i;
const allChickenPieces: readonly ChickenPiece[] = ['Pechuga', 'Pierna', 'Ala', 'Contra'];

export function chickenPiecesFor(name: string, type: ChickenPieceType): readonly ChickenPiece[] {
  if (wholeChicken.test(name) || halfChicken.test(name)) return allChickenPieces;
  if (quarterPrefix.test(name)) {
    if (/\bmixto\b/i.test(name)) return allChickenPieces;
    if (/\b(?:pierna|contra)\b/i.test(name)) return ['Pierna', 'Contra'];
    const hasBreast = /\b(?:pecho|pechuga|pechera)\b/i.test(name);
    const hasWing = /\bala\b/i.test(name);
    if (hasBreast) return hasWing ? ['Pechuga', 'Ala'] : ['Pechuga'];
    if (hasWing) return ['Pechuga', 'Ala'];
  }
  if (type === 'leg_thigh') return ['Pierna', 'Contra'];
  if (type === 'breast_wing') return ['Pechuga', 'Ala'];
  return allChickenPieces;
}

export function chickenPieceLimits(name: string, options: readonly ChickenPiece[]) {
  if (wholeChicken.test(name)) return { min: 8, max: 8, perPiece: 8 };
  if (halfChicken.test(name)) return { min: 4, max: 4, perPiece: 4 };
  const count = quarterPrefix.test(name) ? Math.min(2, options.length) : 1;
  return { min: count, max: count, perPiece: count };
}

function cutDescriptions(choice: ChickenCustomization, plateCount = 1) {
  const cuts = 'cuts' in choice
    ? choice.cuts
    : (choice.pieces ?? (choice.piece ? [choice.piece] : [])).map(piece => ({ piece, preparation: choice.preparation }));
  const plural = plateCount > 1 && cuts.length === 1;
  return cuts.map(({ piece, preparation }) => `${piece}${plural ? 's' : ''} ${preparationLabel(preparation)}`);
}

export function customizationKey(choice: ChickenCustomization) {
  // El orden de selección no cambia el plato. Los cortes repetidos sí cuentan.
  return JSON.stringify([cutDescriptions(choice).sort(), [...choice.accompaniments].sort()]);
}

export function customizationLabel(choice: ChickenCustomization) {
  return `${cutDescriptions(choice).join(' + ')} · ${choice.accompaniments.join(', ') || 'Sin acompañamientos'}`;
}

export function ticketCustomizationLabel(choice: ChickenCustomization, plateCount = 1) {
  const descriptions = cutDescriptions(choice, plateCount);
  const details = descriptions.join(' + ');
  // En un cuarto, medio o entero la cantidad corresponde al plato completo.
  const cuts = plateCount <= 1 ? details : descriptions.length > 1
    ? `${plateCount} × (${details})`
    : `${plateCount} ${details}`.trim();
  const missing = chickenAccompaniments.filter(side => !choice.accompaniments.includes(side));
  if (!missing.length) return cuts;
  const note = missing.length === chickenAccompaniments.length
    ? 'Sin guarniciones'
    : `Sin ${missing.join(' ni ').toLowerCase()}`;
  return cuts ? `${cuts} · ${note}` : note;
}
