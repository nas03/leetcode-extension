import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileExists, writeNewFile } from '../../problemFileDisk';

// BACKLOG P1-9c: the disk behind two of the seam's deps (`fileExists` and `writeFile`, src/problemFile.ts). The seam's
// own specs prove how it answers what its deps report, on fakes; these run Node's file system in a folder of their own
// under the system's temporary directory, removed after each spec. POSIX paths: the specs run on macOS and Linux.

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

  describe('fileExists', () => {
    it('is true for a file and for a folder', async () => {
      await mkdir(join(root, 'leetcode'));
      await writeFile(file(), 'x = 1\n');

      expect(await fileExists(file())).toBe(true);
      expect(await fileExists(join(root, 'leetcode'))).toBe(true);
    });

    // The usual case the first time a problem is picked. The seam reports every rejection of this dep, so a missing file
    // must not be one
    it('is false when nothing is at the path, whether its folder exists or not', async () => {
      expect(await fileExists(file())).toBe(false);
      await mkdir(join(root, 'leetcode'));
      expect(await fileExists(file())).toBe(false);
    });

    // [executed] Node's `stat` rejects with ENOTDIR here
    it('is false, not a rejection, when a folder on the way to the path is a regular file', async () => {
      await writeFile(join(root, 'leetcode'), 'not a folder');

      expect(await fileExists(file())).toBe(false);
    });

    it('rejects with the error for any other failure', async () => {
      // A name of 300 characters is longer than a file system takes: ENAMETOOLONG, neither ENOENT nor ENOTDIR
      await expect(fileExists(join(root, 'a'.repeat(300)))).rejects.toMatchObject({ code: 'ENAMETOOLONG' });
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
