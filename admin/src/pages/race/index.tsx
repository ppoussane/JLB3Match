import { Checks } from './Checks';
import { Coins } from './Coins';
import { LevelPage } from './LevelPage';
import { Levels } from './Levels';
import { Overview } from './Overview';
import { PlayerPage } from './PlayerPage';
import { Players } from './Players';
import { Reports } from './Reports';
import { Vehicles } from './Vehicles';

/** Jaddeh's own part of the panel, under /admin/race. Null: there's no such page. */
export function racePage(page = '', id = '') {
  switch (page) {
    case '':
      return <Overview />;
    case 'levels':
      return id ? <LevelPage key={id} id={id} /> : <Levels />;
    case 'checks':
      return <Checks />;
    case 'vehicles':
      return <Vehicles />;
    case 'players':
      return id ? <PlayerPage key={id} id={Number(id)} /> : <Players />;
    case 'coins':
      return <Coins />;
    case 'reports':
      return <Reports />;
    default:
      return null;
  }
}
