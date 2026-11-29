/**
 * The six tile types. Each has its own colour AND frame shape, so the board stays readable
 * when every face wears the same kit (and for colour-blind players).
 */
export type Shape = 'circle' | 'square' | 'diamond' | 'hexagon' | 'shield' | 'star';

export interface PieceStyle {
  name: string;
  color: string;
  dark: string;
  shape: Shape;
}

export const PIECES: PieceStyle[] = [
  { name: 'Red', color: '#ff3d47', dark: '#9e0f1d', shape: 'circle' },
  { name: 'Blue', color: '#2f8dff', dark: '#0d3b94', shape: 'square' },
  { name: 'Green', color: '#35d45e', dark: '#0b7029', shape: 'diamond' },
  { name: 'Yellow', color: '#ffcb2b', dark: '#a86a00', shape: 'hexagon' },
  { name: 'Purple', color: '#b45cff', dark: '#561a9c', shape: 'shield' },
  { name: 'Orange', color: '#ff8a1f', dark: '#a84300', shape: 'star' },
];
