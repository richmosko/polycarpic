// The export's response (POLY-110 ruling R6): build the file inside one REPEATABLE READ transaction, answer 200 with a stream of it, and write
// the receipt only when the consumer has pulled past the last chunk. The stream ends after COMMIT, never before; an error, a cancel, the 120 s cap
// or a failed COMMIT rolls the transaction back and errors the stream, so no event and no mail exist for a download that did not finish (S16, RV2).
// Nothing touches disk, and the buffer is dropped on every exit path.
import { HttpError } from '@poly/auth/web';
import { withSession } from '@poly/db';
import { buildExport, completeExport, ExportDeadline, ExportRefused, EXPORT_CONTENT_TYPE, type BuiltExport } from '@poly/ledger';

export interface ExportLimits {
  /** The buffer cap in bytes (C3.2, unmeasured). */
  maxBytes: number;
  /** One wall clock from begin to COMMIT, milliseconds (C3.1, unmeasured). */
  deadlineMs: number;
  /** Exports at once in this process (C3.3). One: an export holds about twice its file in memory (measured, arch-verdict M1), so two at the 64 MiB cap are about 280 MiB more than staging's 384m web container has; the on-box measurement is POLY-189. */
  concurrent: number;
}
export const EXPORT_LIMITS: ExportLimits = { maxBytes: 64 * 1024 * 1024, deadlineMs: 120_000, concurrent: 1 };

let running = 0;
/** In flight in this process, for the tests. */
export const exportsRunning = (): number => running;

const STATUS: Record<ExportRefused['code'], number> = { not_found: 404, step_up_required: 403, too_many: 429, export_too_large: 422 };
/** The database's and the module's refusals as the HttpError a route answers with. */
export function asHttpError(e: unknown): unknown {
  return e instanceof ExportRefused ? new HttpError(STATUS[e.code], e.code) : e;
}

export const exportHeaders = (fileName: string): Record<string, string> => ({
  'content-type': EXPORT_CONTENT_TYPE,
  'content-disposition': `attachment; filename="${fileName}"`,
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
});

/**
 * Starts an export for the session's handle. Resolves to the 200 response once the file is built, or rejects before any byte with an HttpError (or
 * whatever else went wrong, which is a 500). A second export in this process is refused with 429 before anything is begun.
 */
export function startExport(handle: string, entityId: string, limits: ExportLimits = EXPORT_LIMITS, report?: (outcome: 'ok' | 'error', rows: number) => void, onFailure?: (e: unknown) => void): Promise<Response> {
  if (running >= limits.concurrent) return Promise.reject(new HttpError(429, 'too_many'));
  running++;
  const deadline = Date.now() + limits.deadlineMs;
  return new Promise<Response>((resolve, reject) => {
    let responded = false;
    let failed = false;
    let noted = false;
    // The failure is told once, at the moment it is known: before the stream errors, so an operator's line exists when the client sees the error.
    const note = (e: unknown): void => {
      if (noted) return;
      noted = true;
      onFailure?.(e);
    };
    let built: BuiltExport | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finish!: { ok: () => void; fail: (e: unknown) => void };
    const finished = new Promise<void>((ok, fail) => (finish = { ok, fail: (e: unknown) => { note(e); fail(e); } }));
    finished.catch(() => {});
    let committed: Promise<void> = Promise.resolve();

    const work = withSession(
      handle,
      async (tx) => {
        built = await buildExport(tx, entityId, { maxBytes: limits.maxBytes, deadline });
        const file = built;
        let next = 0;
        let ctrl: ReadableStreamDefaultController<Uint8Array> | undefined;
        const stream = new ReadableStream<Uint8Array>(
          {
            start(controller) {
              ctrl = controller;
            },
            async pull(controller) {
              if (next < file.parts.length) {
                controller.enqueue(file.parts[next++]!);
                return;
              }
              // The consumer asked for more after the last chunk: write the receipt, let the transaction commit, then end the stream.
              try {
                await completeExport(tx, entityId, file);
                finish.ok();
                await committed;
                controller.close();
              } catch (e) {
                finish.fail(e);
                throw e;
              }
            },
            cancel(reason) {
              finish.fail(reason ?? new Error('export cancelled'));
            },
          },
          { highWaterMark: 0 },
        );
        timer = setTimeout(() => {
          const e = new ExportDeadline();
          finish.fail(e);
          try {
            ctrl?.error(e);
          } catch {
            // the stream has already ended
          }
        }, Math.max(0, deadline - Date.now()));
        responded = true;
        resolve(new Response(stream, { status: 200, headers: exportHeaders(file.fileName) }));
        await finished;
      },
      { isolation: 'repeatable read' },
    );
    committed = work;
    work
      .catch((e: unknown) => {
        failed = true;
        // A refusal before any byte is the route's own `export.refused`; anything else, or any failure after the response began, is an error line.
        if (responded || !(e instanceof ExportRefused || e instanceof HttpError)) note(e);
        if (!responded) reject(asHttpError(e));
      })
      .finally(() => {
        report?.(failed ? 'error' : 'ok', built?.rows ?? 0);
        running--;
        clearTimeout(timer);
        built?.dispose();
      });
  });
}
