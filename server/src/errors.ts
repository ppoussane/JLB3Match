/** An error with an HTTP status, sent to the client as JSON `{ error, message, ...extra }`. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const invalid = (message: string): HttpError => new HttpError(400, 'invalid', message);
export const notFound = (what: string): HttpError => new HttpError(404, 'not_found', `${what} not found.`);
export const conflict = (code: string, message: string, extra?: Record<string, unknown>): HttpError => new HttpError(409, code, message, extra);

/** MySQL duplicate key error (ER_DUP_ENTRY). */
export const isDuplicateKey = (e: unknown): boolean => (e as { code?: string; errno?: number })?.code === 'ER_DUP_ENTRY' || (e as { errno?: number })?.errno === 1062;

/** MySQL foreign key violation when deleting a referenced row (ER_ROW_IS_REFERENCED_2). */
export const isReferenced = (e: unknown): boolean => {
  const errno = (e as { errno?: number })?.errno;
  return errno === 1451 || errno === 1217;
};
