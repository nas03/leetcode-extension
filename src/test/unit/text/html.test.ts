import { describe, expect, it } from 'vitest';
import { htmlToText } from '../../../text/html';
import { twoSumQuestion } from '../fixtures';

describe('htmlToText', () => {
  it('keeps the prose and constraints, drops the Examples section', () => {
    const text = htmlToText(twoSumQuestion.content);

    expect(text).toContain("Given an array of integers 'nums' and an integer 'target'");
    expect(text).toContain('You can return the answer in any order');
    expect(text).toContain('Only one valid answer exists.');
    expect(text).not.toContain('Example 1');
    expect(text).not.toContain('Input:');
    expect(text).not.toContain('Explanation:');
    expect(text).not.toContain('<p>');
    expect(text).not.toContain('<code>');
  });

  it('decodes entities, converts <sup> to ^ and renders <li> as bullets', () => {
    const text = htmlToText(twoSumQuestion.content);

    expect(text).toContain("• '2 <= nums.length <= 10^4'");
    expect(text).toContain("• '-10^9 <= nums[i] <= 10^9'");
    expect(text).toContain('• Only one valid answer exists.');
    expect(text).toContain("'O(n^2)'");
    expect(text).not.toContain('&lt;');
    expect(text).not.toContain('&nbsp;');
  });

  it('renders <pre> blocks that survive (no Examples heading) as plain lines', () => {
    // KNOWN QUIRK (pinned, not endorsed): the <pre> handler indents code by four
    // spaces, but the whitespace cleanup at the end of htmlToText collapses
    // runs of spaces and strips a single leading space after each newline, so no
    // indentation survives. Harmless today because <pre> blocks normally live in
    // the removed Examples section.
    const text = htmlToText('<p>Return the answer.</p><pre>a + b\n  c</pre>');

    expect(text).toBe('Return the answer.\n\na + b\nc');
  });

  it('collapses runs of blank lines and trims the ends', () => {
    const text = htmlToText('<p>one</p><p></p><p></p><p>two</p>');

    expect(text.startsWith('one')).toBe(true);
    expect(text.endsWith('two')).toBe(true);
    expect(text).not.toMatch(/\n{3,}/);
  });

  it('degrades gracefully on empty input', () => {
    expect(htmlToText('')).toBe('');
  });
});
