// A tiny typed event bus: the bridge between the React UI and the Phaser game.

export type EndReason = 'fuel' | 'wreck' | 'flip';

export interface HudState {
  distance: number;
  best: number;
  coins: number;
  fuel: number; // 0..1
  health: number; // 0..1
  speedKmh: number;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'bonus' | 'warn' | 'info' | 'repair';
}

export interface Lights {
  lit: number; // how many lamps are on (0-3)
  green: boolean; // all three green: go!
  show: boolean;
}

export interface RunResult {
  reason: EndReason;
  levelId: string;
  carId: string;
  level: string; // level name
  stars: number; // 0-3 for this run
  goals: [number, number, number];
  distance: number;
  best: number;
  newBest: boolean;
  coins: number;
  bonus: number;
  bank: number;
  flips: number;
  bestAir: number;
}

/** The server's answer for a counted run (signed-in players only). */
export interface RunRank {
  levelId: string;
  best: number;
  newBest: boolean;
  rank: number | null;
}

type Events = {
  'ui:start': void;
  'ui:pause': void;
  'ui:resume': void;
  'ui:restart': void;
  'ui:title': void;
  'ui:input': { gas?: boolean; brake?: boolean };
  'ui:mute': boolean;
  'game:hud': HudState;
  'game:toast': Toast;
  'game:lights': Lights;
  'game:runstart': { levelId: string; carId: string };
  'game:over': RunResult;
  'net:runresult': RunRank;
};

type Handler<T> = (payload: T) => void;
type Args<T> = [T] extends [void] ? [] : [T];

class Bus<E> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();

  on<K extends keyof E>(name: K, handler: Handler<E[K]>): () => void {
    let set = this.handlers.get(name);
    if (!set) {
      set = new Set();
      this.handlers.set(name, set);
    }
    set.add(handler as Handler<never>);
    return () => this.off(name, handler);
  }

  off<K extends keyof E>(name: K, handler: Handler<E[K]>): void {
    this.handlers.get(name)?.delete(handler as Handler<never>);
  }

  emit<K extends keyof E>(name: K, ...args: Args<E[K]>): void {
    const set = this.handlers.get(name);
    if (!set) return;
    for (const h of [...set]) (h as Handler<unknown>)(args[0]);
  }
}

export const bus = new Bus<Events>();
