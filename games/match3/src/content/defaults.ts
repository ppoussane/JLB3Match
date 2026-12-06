/**
 * The content the game ships with: fictional clubs, their squads and stadiums, and four seasons.
 * The game falls back to it when the server can't be reached, and the server copies it into an empty
 * database on its first start (seasons added later reach older databases once: see server/src/seed.ts).
 * After that, the admin panel is where content is edited.
 */
import { Rng } from '../core/rng';
import { withBonusLevels } from './bonus-levels';
import { SEASON_1_LEVELS, SEASON_2_LEVELS, SEASON_3_LEVELS, SEASON_4_LEVELS } from './default-levels';
import { type Beard, type Content, type HairStyle, type Mouth, PITCH_COLORS, type PlayerDef, type PlayerFace, type Position, type SeasonDef, type StadiumDef, type TeamDef } from './types';

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const SKINS = ['#f7d7bd', '#eec09a', '#d9a273', '#b97b4b', '#8d5634', '#5e3721'];
const HAIR = ['#1c130e', '#3b2416', '#6b4423', '#c99a45', '#a8432a', '#e9e1d3'];
const STYLES: HairStyle[] = ['short', 'buzz', 'curly', 'afro', 'long', 'mohawk', 'spiky', 'bald', 'bun'];
const BEARD_ODDS: Beard[] = ['none', 'none', 'none', 'stubble', 'full', 'goatee', 'mustache'];
const MOUTHS: Mouth[] = ['smile', 'grin', 'determined'];

const FIRST = [
  'Leo', 'Mateo', 'Kofi', 'Hugo', 'Ravi', 'Tomas', 'Yusuf', 'Felix', 'Andre', 'Dario', 'Emil', 'Kenji', 'Luca', 'Omar',
  'Sami', 'Theo', 'Viktor', 'Zane', 'Bruno', 'Caio', 'Elias', 'Finn', 'Idris', 'Jonas', 'Karim', 'Lars', 'Milo', 'Nico',
  'Oscar', 'Pablo', 'Quinn', 'Rafa', 'Tariq', 'Ugo', 'Vito', 'Wes', 'Arjun', 'Basil', 'Cyril', 'Dev', 'Ezra', 'Gael',
];
const LAST = [
  'Okafor', 'Lindqvist', 'Moreau', 'Tanaka', 'Kowalski', 'Haddad', 'Brennan', 'Mensah', 'Novak', 'Duarte', 'Fischer',
  'Petrov', 'Bakker', 'Calloway', 'Delgado', 'Fontaine', 'Garrido', 'Holm', 'Ivanov', 'Jansen', 'Laurent', 'Marsh',
  'Oyelaran', 'Pereira', 'Quinlan', 'Rahman', 'Sato', 'Ueda', 'Vance', 'Whitlock', 'Yilmaz', 'Abara', 'Brandt', 'Castell',
  'Dunmore', 'Ekwueme', 'Farrow', 'Grieve', 'Hollis', 'Iwata', 'Kessler', 'Lowe', 'Mbeki', 'Nordahl', 'Orsini', 'Pryce',
];

const positionFor = (n: number): Position =>
  [1, 13, 23].includes(n) ? 'GK' : [2, 3, 4, 5, 6, 12, 15].includes(n) ? 'DF' : [9, 11, 19, 21, 22].includes(n) ? 'FW' : 'MF';

/**
 * A deterministic squad of cartoon players. The first six are the faces the prototype always showed for
 * the club, so the default line-up looks the same as before.
 */
function squad(slug: string, teamId: number, size: number): PlayerDef[] {
  const rng = new Rng(hash(slug));
  const styles = rng.shuffle([...STYLES]);
  const numbers = rng.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14, 17, 19, 21, 23]);
  const faces: PlayerFace[] = Array.from({ length: size }, (_, i) => {
    const hair = styles[i % styles.length];
    const skin = rng.pick(SKINS);
    const darkSkin = SKINS.indexOf(skin) >= 4;
    return {
      skin,
      hair,
      // Very light hair colours read badly on light skin, so keep them for darker tones.
      hairColor: darkSkin ? rng.pick(HAIR.slice(0, 3).concat('#e9e1d3')) : rng.pick(HAIR.slice(0, 5)),
      beard: rng.pick(BEARD_ODDS),
      mouth: rng.pick(MOUTHS),
      eyes: rng.next() < 0.2 ? 'happy' : 'open',
      headband: hair === 'long' || (hair !== 'afro' && rng.next() < 0.12),
      brow: Math.round((rng.next() * 2 - 1) * 100) / 100,
    };
  });
  const names = new Rng(hash(`${slug}-names`));
  const firsts = names.shuffle([...FIRST]);
  const lasts = names.shuffle([...LAST]);
  return faces.map((face, i) => ({
    id: teamId * 100 + i + 1,
    name: `${firsts[i]} ${lasts[i]}`,
    number: numbers[i],
    position: positionFor(numbers[i]),
    face,
    photo: null,
  }));
}

const team = (
  id: number,
  slug: string,
  name: string,
  short: string,
  primary: string,
  secondary: string,
  trim: string,
  pattern: TeamDef['pattern'],
): TeamDef => ({ id, slug, name, short, primary, secondary, trim, pattern, badge: null, stadiumId: id, players: squad(slug, id, 14) });

export const DEFAULT_TEAMS: TeamDef[] = [
  team(1, 'crimson', 'Crimson Lions', 'CL', '#d7263d', '#ffffff', '#ffffff', 'plain'),
  team(2, 'azure', 'Azure Mariners', 'AM', '#4fb3ff', '#ffffff', '#0b3d91', 'stripes'),
  team(3, 'emerald', 'Emerald Rangers', 'ER', '#18a058', '#ffffff', '#ffffff', 'hoops'),
  team(4, 'golden', 'Golden Wolves', 'GW', '#ffc414', '#151515', '#151515', 'stripes'),
  team(5, 'violet', 'Violet Royals', 'VR', '#6a2fd1', '#ffd54f', '#ffd54f', 'sash'),
  team(6, 'midnight', 'Midnight Hawks', 'MH', '#1c2c5b', '#ff7a1a', '#ff7a1a', 'plain'),
  team(7, 'ember', 'Ember City', 'EC', '#ff5a1f', '#1a1a1a', '#1a1a1a', 'halves'),
  team(8, 'silver', 'Silver Falcons', 'SF', '#e9edf2', '#c8102e', '#c8102e', 'sash'),
];

const stadium = (
  id: number,
  name: string,
  city: string,
  capacity: number,
  sky: StadiumDef['sky'],
  seats: string,
  accent: string,
  grass = '#1f8a3e',
): StadiumDef => ({ id, name, city, capacity, sky, seats, accent, grass, image: null });

export const DEFAULT_STADIUMS: StadiumDef[] = [
  // Home grounds, one per club (same id as the club).
  stadium(1, "Lion's Den", 'Redhaven', 42000, 'night', '#d7263d', '#ffffff'),
  stadium(2, 'Harbour Park', 'Bayport', 36000, 'dusk', '#4fb3ff', '#0b3d91', '#22924a'),
  stadium(3, 'Greenwood Ground', 'Ashford', 28000, 'day', '#18a058', '#ffffff', '#2a9a48'),
  stadium(4, 'The Wolfpit', 'Goldfield', 39000, 'night', '#ffc414', '#151515'),
  stadium(5, 'Royal Crescent', 'Kingsbridge', 47000, 'dusk', '#6a2fd1', '#ffd54f', '#1d8640'),
  stadium(6, "Hawk's Nest", 'Duskmoor', 33000, 'night', '#1c2c5b', '#ff7a1a'),
  stadium(7, 'The Furnace', 'Ember City', 31000, 'night', '#ff5a1f', '#1a1a1a', '#1b8139'),
  stadium(8, 'Falcon Heights', 'Silverton', 44000, 'day', '#c8102e', '#e9edf2', '#26914a'),
  // Grounds for the away seasons.
  stadium(9, 'National Stadium', 'Capital City', 90000, 'night', '#ffffff', '#c9a227', '#1e8c3f'),
  stadium(10, 'Riverside Arena', 'Millbrook', 30000, 'day', '#2b6cb0', '#f6e05e', '#2c9a4c'),
  stadium(11, 'Sea View Park', 'Port Marlow', 22000, 'dusk', '#0f766e', '#fde68a', '#24914a'),
  stadium(12, 'Mountain Ground', 'Highcliff', 15000, 'day', '#7c3aed', '#f8fafc', '#2f9e52'),
];

/**
 * Each season has its own shade of pitch green (PITCH_COLORS, in order). Each also has four random bonus levels
 * spread through it (bonus-levels.ts), one of each difficulty.
 */
export const DEFAULT_SEASONS: SeasonDef[] = (<SeasonDef[]>[
  { id: 1, name: 'Home Season', venue: 'home', stadiums: [], pitch: PITCH_COLORS[0], startsAt: null, endsAt: null, levels: SEASON_1_LEVELS },
  { id: 2, name: 'Away Days', venue: 'list', stadiums: [9, 10, 11, 12], pitch: PITCH_COLORS[1], startsAt: null, endsAt: null, levels: SEASON_2_LEVELS },
  // Away at other clubs' grounds, the semi-final at Mountain Ground and the final at the National Stadium.
  { id: 3, name: 'Cup Run', venue: 'list', stadiums: [3, 6, 1, 8, 4, 7, 2, 5, 12, 9], pitch: PITCH_COLORS[2], startsAt: null, endsAt: null, levels: SEASON_3_LEVELS },
  // Tall 8 x 11 boards, with the title decided at the National Stadium.
  { id: 4, name: 'Title Race', venue: 'list', stadiums: [10, 2, 5, 11, 7, 4, 12, 1, 8, 9], pitch: PITCH_COLORS[3], startsAt: null, endsAt: null, levels: SEASON_4_LEVELS },
]).map((s) => withBonusLevels(s));

export const DEFAULT_CONTENT: Content = {
  version: 'builtin-4',
  teams: DEFAULT_TEAMS,
  stadiums: DEFAULT_STADIUMS,
  seasons: DEFAULT_SEASONS,
};
