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

export function chickenPiecesFor(type: 'leg_thigh' | 'breast_wing' | 'all'): readonly ChickenPiece[] {
  if (type === 'leg_thigh') return ['Pierna', 'Contra'];
  if (type === 'breast_wing') return ['Pechuga', 'Ala'];
  return ['Pechuga', 'Pierna', 'Ala', 'Contra'];
}

export function requiredChickenPieces(name: string) {
  return /^\s*(?:1\s*\/\s*4|cuarto)\b/i.test(name) ? 2 : 1;
}

export function customizationLabel(choice: ChickenCustomization) {
  const cuts = 'cuts' in choice
    ? choice.cuts
    : (choice.pieces ?? (choice.piece ? [choice.piece] : [])).map(piece => ({ piece, preparation: choice.preparation }));
  const details = cuts.map(({ piece, preparation }) => `${piece} ${preparation === 'Espiedo' ? 'Brasa' : preparation}`);
  return `${details.join(' + ')} · ${choice.accompaniments.join(', ') || 'Sin acompañamientos'}`;
}
