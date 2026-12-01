// The disk behind three of the seam's deps (src/problemFile.ts, BACKLOG P1-9c, P2-33): what is at a problem's path
// already, how a new file is written and how an empty one is filled, so that nothing is written over. No `vscode` here — Node's file system
// only — so that a unit spec runs it against a real folder.
import { constants } from 'fs';
import { mkdir, open, stat, writeFile } from 'fs/promises';
import type { PathKind } from './problemFile';
import { dirname } from 'path';

/** True when `error` carries Node's error `code`, as the file system's errors name theirs. */
function failsWith(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;
}

/**
 * What is at `path` (BACKLOG P2-33): a folder, an empty file (zero bytes), a file with content — or nothing. Nothing there
 * is no failure, although Node reports it as an error: `ENOENT` when `path` is missing, with its folder or without (the
 * usual case the first time a problem is picked), and `ENOTDIR` when a folder on the way to it is a regular file. The
 * seam reports every rejection of this dep, so both are answered with `'nothing'`. Anything else — no permission, a name
 * too long — rejects with Node's error. A link is followed.
 */
export async function whatIsAt(path: string): Promise<PathKind> {
  try {
    const found = await stat(path);
    // Only a regular file of zero bytes is empty: a device or a pipe reads as zero bytes too, and is no file to fill
    return found.isDirectory() ? 'folder' : found.isFile() && found.size === 0 ? 'empty' : 'file';
  } catch (error) {
    if (failsWith(error, 'ENOENT') || failsWith(error, 'ENOTDIR')) {
      return 'nothing';
    }
    throw error;
  }
}

/**
 * Write `content` into the empty file at `path` without writing over a byte (BACKLOG P2-33). The file is opened to append
 * and not created — no file there rejects with Node's `ENOENT` —; one that holds something by now rejects with an error
 * whose `code` is `EEXIST`, which the seam takes as "the file is there now" and answers by opening it. Should something
 * be written into the file between that look and the write, the append puts the content after it: nothing is lost.
 */
export async function fillEmptyFile(path: string, content: string): Promise<void> {
  const handle = await open(path, constants.O_WRONLY | constants.O_APPEND);
  try {
    if ((await handle.stat()).size !== 0) {
      throw Object.assign(new Error(`EEXIST: the file is no longer empty, '${path}'`), { code: 'EEXIST' });
    }
    await handle.writeFile(content, 'utf8');
  } finally {
    await handle.close();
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
