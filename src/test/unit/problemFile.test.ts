import { describe, expect, it } from 'vitest';
import { solutionFileName, solutionFolder } from '../../problemFile';

// BACKLOG P1-9a, the first slice of "LeetCode: New Problem File": how such a file is named and where it goes. The step
// that creates or opens the file is the next slice (P1-9b), the command after it (P1-9c).

describe('solutionFileName', () => {
  it("names a file after LeetCode's number of the problem and its own slug", () => {
    // LeetCode's slug of "Pascal's Triangle" is `pascals-triangle`, not the "pascal-s-triangle" its title would give
    // (CLAUDE.md, Gotchas). The slug is taken as given: that a pick hands LeetCode's is the seam's to prove (P1-9b)
    expect(solutionFileName(1, 'two-sum')).toBe('1-two-sum.py');
    expect(solutionFileName(118, 'pascals-triangle')).toBe('118-pascals-triangle.py');
  });

  it('writes a hyphen for whatever is not a letter, a digit or a hyphen, so that the slug cannot name a path outside the folder', () => {
    expect(solutionFileName(1, '../../two/sum')).toBe('1-------two-sum.py');
    expect(solutionFileName(1, 'a b:c?')).toBe('1-a-b-c-.py');
  });

  // `parseInt` gives NaN for an id that does not begin with a number
  it('names a problem whose number is not a whole number by its slug alone', () => {
    expect(solutionFileName(NaN, 'two-sum')).toBe('two-sum.py');
  });
});

describe('solutionFolder', () => {
  // [the folder it gives, the setting, its value, the workspace folders]. POSIX paths: the specs run on macOS and Linux
  const cases: [string | undefined, string, string, string[]][] = [
    ['/ws/leetcode', 'unset', '', ['/ws', '/other']],
    ['/ws/leetcode', 'blank', '  ', ['/ws']],
    [undefined, 'unset, and no folder is open', '', []],
    ['/elsewhere/solutions', 'an absolute path', '/elsewhere/solutions', ['/ws']],
    ['/elsewhere/solutions', 'an absolute path, and no folder is open', '/elsewhere/solutions', []],
    ['/elsewhere/solutions', 'an absolute path with blanks around it', '  /elsewhere/solutions  ', ['/ws']],
    ['/ws/solutions', 'a relative path', 'solutions', ['/ws', '/other']],
    [undefined, 'a relative path, and no folder is open', 'solutions', []],
  ];

  it.each(cases)('is %j when the setting is %s', (expected, _, setting, workspaceFolders) => {
    expect(solutionFolder(setting, workspaceFolders)).toBe(expected);
  });
});
