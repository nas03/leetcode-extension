// The disk behind three of the seam's deps (src/problemFile.ts, BACKLOG P1-9c, P2-33): what is at a problem's path
// already, how a new file is written and how an empty one is filled, so that nothing is written over — and, since BACKLOG P2-331, a file's
// real path, by which the command tells an open document from the file it looks for (src/newFile.ts). No `vscode` here — Node's file system
// only — so that a unit spec runs it against a real folder. Of the seam's module it takes the type `PathKind` and `hasCode`, which reads
// the code of Node's errors (BACKLOG P2-34).
import { constants } from 'fs';
import { lstat, mkdir, open, realpath, stat, writeFile } from 'fs/promises';
import { hasCode } from './problemFile';
import type { PathKind } from './problemFile';
import { dirname } from 'path';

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
    if (hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')) {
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
 * The real path of the file at `path`: every link on the way followed, and every name as the disk keeps it. Two spellings of one
 * file — a folder named through a link to it, or in another case on a disk that ignores case — give one answer (BACKLOG P2-331).
 * Where Node cannot read it — nothing at the path, a folder on the way that is a regular file — `path` is given back as it is
 * spelled, whatever the error: a comparison made with it is not to fail on a path that is no file.
 */
export async function realPath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    return path;
  }
}

/**
 * Write `content` to a new file at `path`, creating its folder when it is not there. Nothing is written over:
 * Node's create-only flag refuses every name that is taken, a link included, and over a file it rejects with
 * `EEXIST` — which the seam takes as "the file is there now" and answers by opening it. That code must come
 * from the write alone, so an error of the folder creation — Node gives `EEXIST` there too, when a regular
 * file is where the folder should go — is thrown on as a new error without a code, which keeps the first as
 * its `cause`. On Windows the flag does not refuse a link whose target is missing — the write resolved there, and a spec's
 * `EEXIST` did not come (BACKLOG INFRA-185, CI run 47090259084) —, so a link at `path` is refused with `EEXIST` before the write,
 * on every system: elsewhere the flag would refuse it all the same.
 */
export async function writeNewFile(path: string, content: string): Promise<void> {
  try {
    await mkdir(dirname(path), { recursive: true });
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : String(error), { cause: error });
  }
  if (await isLink(path)) {
    throw Object.assign(new Error(`EEXIST: a link is at the path, '${path}'`), { code: 'EEXIST' });
  }
  await writeFile(path, content, { flag: 'wx' });
}

/** Whether a link is at `path`, its target there or not. Nothing at the path, or any failure to look, is no link: the write then answers. */
async function isLink(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isSymbolicLink();
  } catch {
    return false;
  }
}
