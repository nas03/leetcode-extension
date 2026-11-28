import { describe, expect, it } from 'vitest';
import { removeExamples, removeExamplesFromHtml } from '../../../text/examples';
import { twoSumQuestion } from '../fixtures';

describe('removeExamplesFromHtml', () => {
  it('cuts the Examples block out of a description and keeps every other line byte for byte', () => {
    const lines = twoSumQuestion.content.split('\n');

    // Lines 3–13 are the two examples with their <pre> blocks; the cut ends at the Constraints heading.
    expect(removeExamplesFromHtml(twoSumQuestion.content)).toBe([...lines.slice(0, 3), ...lines.slice(14)].join('\n'));
  });

  it.each([
    ['a paragraph heading', '<p>Example 1:</p>', '<p>Intro</p>'],
    ['an "Examples:" heading', '<p>Examples:</p>', '<p>Intro</p>'],
    // The cut starts at the heading itself, not at the element that encloses it
    ['a bold heading inside another element', '<strong>Example 1:</strong>', '<p>Intro</p><div>'],
  ])('cuts from %s up to the Constraints heading', (_, heading, before) => {
    expect(removeExamplesFromHtml(`${before}${heading}<pre>a</pre><p><strong>Constraints:</strong></p>`))
      .toBe(`${before}<p><strong>Constraints:</strong></p>`);
  });

  it('returns HTML without an Examples heading unchanged, and empty input as empty', () => {
    const html = '<p>Intro</p><ul>\n\t<li>one</li>\n</ul>';

    expect(removeExamplesFromHtml(html)).toBe(html);
    expect(removeExamplesFromHtml('')).toBe('');
  });

  // KNOWN QUIRK (pinned, not endorsed): with no Constraints, Follow-up or Note heading after the examples,
  // everything up to the end of the description is removed. "Follow up:" (no hyphen) is not a heading this
  // function knows (P0-8).
  it('removes everything up to the end of the description when no heading it knows follows the examples', () => {
    expect(removeExamplesFromHtml('<p>Intro</p><p>Example 1:</p><pre>a</pre><p>Follow up:</p>')).toBe('<p>Intro</p>');
  });

  // KNOWN QUIRK (pinned, not endorsed): when no heading pattern matches, the word "example" anywhere in a
  // paragraph removes that paragraph and every paragraph up to the next Constraints, Follow-up or Note
  // heading (P0-8).
  it('removes paragraphs that only mention an example, and the ones after them', () => {
    const html = '<p>Take the first example.</p>\n<p>This paragraph is not about examples.</p>\n<p>Constraints:</p>';

    expect(removeExamplesFromHtml(html)).toBe('<p>Constraints:</p>');
  });
});

describe('removeExamples', () => {
  it.each(['Constraints:', 'Follow-up:', 'Note:'])('removes the lines from an example heading up to the %s line', (heading) => {
    expect(removeExamples(`Given an array.\n\nExample 1:\nInput: nums = [1]\nOutput: 1\n\n${heading}\n1 <= n <= 10`))
      .toBe(`Given an array.\n\n${heading}\n1 <= n <= 10`);
  });

  it('returns text without an example heading byte for byte, and empty input as empty', () => {
    const text = 'Given an array.\n  an indented line  \n\nConstraints:\nx';

    expect(removeExamples(text)).toBe(text);
    expect(removeExamples('')).toBe('');
  });

  // KNOWN QUIRK (pinned, not endorsed): "Example 1:" anywhere in a line starts the section, so a sentence that
  // refers to an example drops its line and every line up to the next heading (P0-8).
  it('drops a line that only mentions "Example 1:", and the lines after it', () => {
    expect(removeExamples('As in Example 1: the answer is unique.\nThis line is no example.\nConstraints:\nx'))
      .toBe('Constraints:\nx');
  });

  // KNOWN QUIRK (pinned, not endorsed): the section ends after 50 lines whatever follows, so the tail of a
  // long Examples section stays in the description (P0-8).
  it('stops removing after 50 lines, so the tail of a long Examples section stays', () => {
    const lines = Array.from({ length: 55 }, (_, i) => `line ${i + 1}`);

    expect(removeExamples(['Example 1:', ...lines].join('\n'))).toBe(lines.slice(50).join('\n'));
  });
});
