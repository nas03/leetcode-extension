/**
 * The request by which CI finds out which VS Code it will download, before the download resolves it (BACKLOG INFRA-12a;
 * the step that makes it is `src/test/ciVersions.ts`, INFRA-12b). No `vscode`, and nothing runs as the module is loaded: the
 * unit spec mocks `https`.
 */
import { ClientRequest, IncomingMessage } from 'http';
import { get } from 'https';

/**
 * Where @vscode/test-electron asks which releases are stable, as its out/download.js spells the address
 * (`vscodeStableReleasesAPI`), with `released=true` as it asks (`fetchStableVersions(true, …)`): the releases that are out —
 * newest first, as the library takes the first of them for the newest. Asked here before the library asks it, so that a cache
 * key can name the build. A spec holds this to the library's module.
 */
export const stableReleasesUrl = 'https://update.code.visualstudio.com/api/releases/stable?released=true';

/** ms the request is given, from its start to its answer: @vscode/test-electron's own timeout of one (its `download`, `timeout = 15_000`). */
export const requestTimeoutMs = 15_000;

/**
 * The body `url` answers with, read as JSON. A rejection says what came: no answer within `timeoutMs` — counted from the
 * request, and again from the last of the answer —, a status other than 200, a body that is not JSON. Whether the answer is a
 * list of releases is `newestStable`'s to read (`src/test/vscodeVersion.ts`).
 */
export function getJson(url: string, timeoutMs: number): Promise<unknown> {
    return new Promise((resolve, reject) => {
        const late = `${url} did not answer within ${timeoutMs} ms`;
        // A clock of its own, from the request on: `request.setTimeout` waits for a socket's silence, and a lookup or a
        // connection that never comes has no socket yet. Either ends the request with the error, which the request then emits.
        const clock = setTimeout(() => request.destroy(new Error(late)), timeoutMs);
        const settle = (outcome: () => void): void => {
            clearTimeout(clock);
            outcome();
        };
        let request: ClientRequest;
        try {
            request = get(url, handle);
        } catch (error) {
            // Thrown as it was asked: nothing is on the way that the clock could end.
            clearTimeout(clock);
            throw error;
        }
        request.on('error', (error) => settle(() => reject(error)));
        request.setTimeout(timeoutMs, () => request.destroy(new Error(late)));

        /** The answer, read as it comes. */
        function handle(response: IncomingMessage): void {
            if (response.statusCode !== 200) {
                response.resume();
                settle(() => reject(new Error(`${url} answered HTTP ${response.statusCode}`)));
                return;
            }
            let body = '';
            response.setEncoding('utf8');
            response.on('data', (chunk: string) => {
                body += chunk;
            });
            response.on('error', (error) => settle(() => reject(error)));
            response.on('end', () => {
                try {
                    const parsed: unknown = JSON.parse(body);
                    settle(() => resolve(parsed));
                } catch (error) {
                    settle(() =>
                        reject(new Error(`${url} did not answer JSON: ${error instanceof Error ? error.message : String(error)}`)),
                    );
                }
            });
        }
    });
}
