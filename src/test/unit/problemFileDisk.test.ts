import { existsSync } from 'fs';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fillEmptyFile, realPath, whatIsAt, writeNewFile } from '../../problemFileDisk';

// BACKLOG P1-9c: the disk behind three of the seam's deps (`whatIsAt`, `writeFile` and, since P2-33, `fillEmptyFile`, src/problemFile.ts) — and, since BACKLOG
// P2-331, a file's real path (`realPath`), by which the command tells the document open with unsaved edits from the file it looks for (src/newFile.ts).
// The seam's own specs prove how it answers what its deps report, on fakes; these run Node's file system in a folder of their own
// under the system's temporary directory, removed after each spec. Paths are joined as the platform writes them; a spec that holds what
// Windows does otherwise says so at it (INFRA-185).

describe('the disk behind a problem file', () => {
  let root: string;
  // The problem's file where the command puts it by default: in a folder named `leetcode`, which is not there until the first write
  const file = (): string => join(root, 'leetcode', '1-two-sum.py');

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'leetcode-problem-file-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  // BACKLOG P2-331: the command found the open document by the path's exact spelling, and an empty file named through a link to its folder — or in another
  // case on a disk that ignores case — was taken for closed and filled under its edits. Two spellings of one file give one answer here; what the
  // command makes of it is the suite's (src/test/suite/newFile.test.ts)
  describe('realPath', () => {
    it('follows a link on the way: a file spelled through a link to its folder and through the folder give one answer, the path the disk keeps', async () => {
      // One folder, and a link to it beside. A junction on Windows: a link to a folder needs no privilege there (ignored on the other systems)
      const real = join(root, 'real');
      const linked = join(root, 'linked');
      await mkdir(join(real, 'leetcode'), { recursive: true });
      await symlink(real, linked, 'junction');
      await writeFile(join(real, 'leetcode', '1-two-sum.py'), '');
      // Node's own, of the file as the disk names it. This folder is under the system's temporary folder, reached by a link itself on macOS
      const onDisk = await realpath(join(real, 'leetcode', '1-two-sum.py'));
      expect(onDisk.endsWith(join('real', 'leetcode', '1-two-sum.py'))).toBe(true);

      expect(await realPath(join(linked, 'leetcode', '1-two-sum.py'))).toBe(onDisk);
      expect(await realPath(join(real, 'leetcode', '1-two-sum.py'))).toBe(onDisk);
    });

    it("gives the disk's own case on a disk that ignores case, and the spelling back where the other case is no file", async () => {
      // The file is `Mixed.py`. Whether `mixed.py` is the same file is the disk's to say: APFS and NTFS say yes, ext4 says no
      await writeFile(join(root, 'Mixed.py'), '');
      const lower = join(root, 'mixed.py');
      const ignoresCase = existsSync(lower);

      // [executed 2026-12-03, macOS arm64, APFS, Node v24.18.0] `…/mixed.py` came back `…/Mixed.py`. On a disk that keeps case there is no such file,
      // and the path comes back as spelled — what nothing at a path gives is the next spec's
      expect(await realPath(lower)).toBe(ignoresCase ? await realpath(join(root, 'Mixed.py')) : lower);
    });

    it('gives the path back as spelled where no file is at it', async () => {
      expect(await realPath(file())).toBe(file());
    });

    // Any failure of Node's, not the missing file alone
    it('gives the path back as spelled where a folder on the way is a regular file', async () => {
      await writeFile(join(root, 'leetcode'), 'not a folder');
      // Node's error is ENOTDIR on macOS and Linux, and ENOENT on Windows (INFRA-185, CI run 47090259084): there it is the missing file's
      await expect(realpath(file())).rejects.toMatchObject({ code: process.platform === 'win32' ? 'ENOENT' : 'ENOTDIR' });

      expect(await realPath(file())).toBe(file());
    });
  });

  describe('whatIsAt', () => {
    // BACKLOG P2-33: the seam fills an empty file, opens one with content and reports a folder
    it('tells an empty file, a file with content and a folder apart', async () => {
      await mkdir(join(root, 'leetcode'));
      await writeFile(file(), '');
      expect(await whatIsAt(file())).toBe('empty');
      await writeFile(file(), '\n');
      expect(await whatIsAt(file())).toBe('file');
      expect(await whatIsAt(join(root, 'leetcode'))).toBe('folder');
    });

    // Zero bytes, and no regular file: filled, a device would be written to and a pipe with no reader would block the open
    // POSIX alone: Windows has no `/dev/null` — the link made there points at nothing, which is nothing at the path (INFRA-185, CI run
    // 47090259084) —, and its device of zero bytes, `NUL`, is not a file a link reaches
    it.skipIf(process.platform === 'win32')('is a file, not an empty one, for a link to a device of zero bytes', async () => {
      await mkdir(join(root, 'leetcode'));
      await symlink('/dev/null', file());

      expect(await whatIsAt(file())).toBe('file');
    });

    // The usual case the first time a problem is picked. The seam reports every rejection of this dep, so a missing file
    // must not be one
    it('is nothing when nothing is at the path, whether its folder exists or not', async () => {
      expect(await whatIsAt(file())).toBe('nothing');
      await mkdir(join(root, 'leetcode'));
      expect(await whatIsAt(file())).toBe('nothing');
    });

    // [executed] Node's `stat` rejects with ENOTDIR here
    it('is nothing, not a rejection, when a folder on the way to the path is a regular file', async () => {
      await writeFile(join(root, 'leetcode'), 'not a folder');

      expect(await whatIsAt(file())).toBe('nothing');
    });

    // POSIX alone: on Windows such a name is answered with ENOENT, the missing file's (INFRA-185, CI run 47090259084); the spec after it
    // holds the rule there
    it.skipIf(process.platform === 'win32')('rejects with the error for any other failure', async () => {
      // A name of 300 characters is longer than a file system takes: ENAMETOOLONG, neither ENOENT nor ENOTDIR
      await expect(whatIsAt(join(root, 'a'.repeat(300)))).rejects.toMatchObject({ code: 'ENAMETOOLONG' });
    });

    it('rejects with the error for any other failure, on every system: a path holding a null byte, which Node refuses before it asks the disk', async () => {
      await expect(whatIsAt(join(root, 'a\0b'))).rejects.toMatchObject({ code: 'ERR_INVALID_ARG_VALUE' });
    });
  });

  describe('fillEmptyFile', () => {
    it('writes into an empty file', async () => {
      await mkdir(join(root, 'leetcode'));
      await writeFile(file(), '');

      await fillEmptyFile(file(), 'x = 1\n');

      expect(await readFile(file(), 'utf8')).toBe('x = 1\n');
    });

    // The seam takes EEXIST as "something is in the file now", and opens it instead of reporting
    it('does not write over a byte: into a file that holds something it rejects with EEXIST, and the file keeps what it had', async () => {
      await mkdir(join(root, 'leetcode'));
      await writeFile(file(), 'x');

      await expect(fillEmptyFile(file(), 'x = 1\n')).rejects.toMatchObject({ code: 'EEXIST' });
      expect(await readFile(file(), 'utf8')).toBe('x');
    });

    it('makes no file where there is none: it rejects with ENOENT', async () => {
      await mkdir(join(root, 'leetcode'));

      await expect(fillEmptyFile(file(), 'x = 1\n')).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(file())).rejects.toMatchObject({ code: 'ENOENT' });
    });
  });

  describe('writeNewFile', () => {
    it('creates the folder that is not there, and writes into one that is', async () => {
      const other = join(root, 'leetcode', '2-add-two-numbers.py');
      await writeNewFile(file(), 'x = 1\n');
      await writeNewFile(other, 'y = 2\n');

      expect(await readFile(file(), 'utf8')).toBe('x = 1\n');
      expect(await readFile(other, 'utf8')).toBe('y = 2\n');
    });

    // The seam takes EEXIST from this dep as "something is at the path now", and opens the file instead of reporting
    it('does not write over a file: it rejects with EEXIST, and the file keeps what it had', async () => {
      await mkdir(join(root, 'leetcode'));
      await writeFile(file(), 'the solution\n');

      await expect(writeNewFile(file(), 'x = 1\n')).rejects.toMatchObject({ code: 'EEXIST' });
      expect(await readFile(file(), 'utf8')).toBe('the solution\n');
    });

    // The flag refuses every name that is taken and does not follow a link: the file a dangling link points to is not made
    it('rejects over a folder at the path and over a link, and writes nothing through the link', async () => {
      await mkdir(join(root, 'leetcode'));
      await mkdir(file());
      const target = join(root, 'made-through-the-link.py');
      const link = join(root, 'leetcode', '2-add-two-numbers.py');
      await symlink(target, link);

      await expect(writeNewFile(file(), 'x = 1\n')).rejects.toThrow();
      await expect(writeNewFile(link, 'x = 1\n')).rejects.toMatchObject({ code: 'EEXIST' });
      await expect(readFile(target)).rejects.toMatchObject({ code: 'ENOENT' });
    });

    it('brings a folder that cannot be created without the code EEXIST', async () => {
      // [executed] Node's `mkdir` rejects with EEXIST here as well, over a regular file
      await writeFile(join(root, 'leetcode'), 'a file where the folder should go');

      const failure = await writeNewFile(file(), 'x = 1\n').then(
        () => {
          throw new Error('expected the write to reject, but it resolved');
        },
        (reason: unknown) => reason as { message: string; code?: unknown; cause?: unknown },
      );

      // What went wrong is still said, and the error it came from is kept
      expect(failure.message).toContain(join(root, 'leetcode'));
      expect(failure.code).toBeUndefined();
      expect(failure.cause).toMatchObject({ code: 'EEXIST' });
    });
  });
});
