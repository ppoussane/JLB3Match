/**
 * What the server writes to its log, which outlives accounts: players and their levels go in it by their numbers, never by
 * username or by a level's name. The game's privacy text says that a deleted account is gone (games/race/src/ui/Privacy.tsx).
 */
export interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string, err?: unknown): void;
}

const stamp = (): string => new Date().toISOString();

export const consoleLogger: Logger = {
  info: (msg) => console.log(`${stamp()} ${msg}`),
  warn: (msg) => console.warn(`${stamp()} WARN ${msg}`),
  error: (msg, err) => console.error(`${stamp()} ERROR ${msg}`, err ?? ''),
};

export const silentLogger: Logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
