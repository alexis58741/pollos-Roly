export type ChickenPiece = 'Pechuga' | 'Ala' | 'Pierna' | 'Contra';
export type ChickenPreparation = 'Broaster' | 'Brasa';
type LegacyPreparation = ChickenPreparation | 'Espiedo' | 'A la plancha';
export type ChickenCut = { piece: ChickenPiece; preparation: ChickenPreparation };
export type ChickenCustomization = {
  accompaniments: ('Arroz' | 'Fideo' | 'Papa')[];
} & (
  | { cuts: ChickenCut[] }
  | { piece?: ChickenPiece; pieces?: ChickenPiece[]; preparation: LegacyPreparation }
);

export const chickenPreparations = ['Broaster', 'Brasa'] as const;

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
  if (wholeChicken.test(name)) return { min: 8, max: 8, perPiece: 2 };
  if (halfChicken.test(name)) return { min: 1, max: options.length, perPiece: 1 };
  const count = quarterPrefix.test(name) ? Math.min(2, options.length) : 1;
  return { min: count, max: count, perPiece: 1 };
}

export function customizationLabel(choice: ChickenCustomization) {
  const cuts = 'cuts' in choice
    ? choice.cuts
    : (choice.pieces ?? (choice.piece ? [choice.piece] : [])).map(piece => ({ piece, preparation: choice.preparation }));
  const details = cuts.map(({ piece, preparation }) => `${piece} ${preparation === 'Espiedo' ? 'Brasa' : preparation}`);
  return `${details.join(' + ')} · ${choice.accompaniments.join(', ') || 'Sin acompañamientos'}`;
}
