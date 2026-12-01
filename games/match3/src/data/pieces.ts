/**
 * The six tile types. Each has its own colour AND frame shape, so the board stays readable (and works for
 * colour-blind players). The colours are spread round the colour wheel and differ in brightness too:
 * yellow is the lightest, then green and orange, with red, blue and purple darker but far apart in hue.
 */
export type Shape = 'circle' | 'square' | 'diamond' | 'hexagon' | 'shield' | 'star';

export interface PieceStyle {
  name: string;
  color: string;
  dark: string;
  shape: Shape;
}

export const PIECES: PieceStyle[] = [
  { name: 'Red', color: '#f0233c', dark: '#8a0a1a', shape: 'circle' },
  { name: 'Blue', color: '#1f86ff', dark: '#0a3c96', shape: 'square' },
  { name: 'Green', color: '#2fd14f', dark: '#0a6b23', shape: 'diamond' },
  { name: 'Yellow', color: '#ffd21f', dark: '#a06c00', shape: 'hexagon' },
  { name: 'Purple', color: '#bf45ff', dark: '#59139a', shape: 'shield' },
  { name: 'Orange', color: '#ff7b16', dark: '#a33f00', shape: 'star' },
];
