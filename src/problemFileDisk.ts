// The disk behind two of the seam's deps (src/problemFile.ts, BACKLOG P1-9c): whether a problem's file is there
// already, and how a new one is written so that nothing is written over. No `vscode` here — Node's file system
// only — so that a unit spec runs it against a real folder.
import { mkdir, stat, writeFile } from 'fs/promises';
import { dirname } from 'path';

/** True when `error` carries Node's error `code`, as the file system's errors name theirs. */
function failsWith(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;
}

/**
 * True when something — a file or a folder — is at `path`; false when nothing is. Nothing there is no failure,
 * although Node reports it as an error: `ENOENT` when `path` is missing, with its folder or without (the usual
 * case the first time a problem is picked), and `ENOTDIR` when a folder on the way to it is a regular file. The
 * seam reports every rejection of this dep, so both are answered with false. Anything else — no permission, a
 * name too long — rejects with Node's error.
 */
export async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (failsWith(error, 'ENOENT') || failsWith(error, 'ENOTDIR')) {
      return false;
    }
    throw error;
  }
}

/**
 * Write `content` to a new file at `path`, creating its folder when it is not there. Nothing is written over:
 * Node's create-only flag refuses every name that is taken, a link included, and over a file it rejects with
 * `EEXIST` — which the seam takes as "the file is there now" and answers by opening it. That code must come
 * from the write alone, so an error of the folder creation — Node gives `EEXIST` there too, when a regular
 * file is where the folder should go — is thrown on as a new error without a code, which keeps the first as
 * its `cause`.
 */
export async function writeNewFile(path: string, content: string): Promise<void> {
  try {
    await mkdir(dirname(path), { recursive: true });
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : String(error), { cause: error });
  }
  await writeFile(path, content, { flag: 'wx' });
}
