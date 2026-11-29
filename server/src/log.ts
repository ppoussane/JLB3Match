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
