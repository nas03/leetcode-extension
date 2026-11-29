import { describe, expect, it } from 'vitest';
import { htmlToText } from '../../../text/html';
import { CODE_BLOCK, removeExamples, removeExamplesFromHtml } from '../../../text/examples';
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

  // The defects P0-8a fixes. Before it: with no Constraints, Follow-up or Note heading the removal went on to the end
  // of the description, "Follow up:" (no hyphen) was no heading, and the word "example" in a paragraph or in the alt
  // text of an image removed that paragraph and every one up to the next heading.
  it('keeps a paragraph that only mentions an example, and the ones after it', () => {
    const html = '<p>Take the first example.</p>\n<p>This paragraph is not about examples.</p>\n<p>Constraints:</p>';

    expect(removeExamplesFromHtml(html)).toBe(html);
  });

  it.each([
    ['a sentence that refers to an example', '<p>As in Example 1: the answer is unique.</p>'],
    ['bold words in the middle of a sentence', '<p>See <strong>Example 1:</strong> for the case of an empty list.</p>'],
    ['the alt text of an image', '<p><img src="tree.png" alt="Example 1: a tree of two nodes"></p>'],
  ])('keeps %s, and the paragraphs after it, with a Constraints heading behind them', (_, passage) => {
    const html = `<p>Intro</p>${passage}<p>Another paragraph.</p><p>Constraints:</p>`;

    expect(removeExamplesFromHtml(html)).toBe(html);
  });

  it('keeps an image outside the examples', () => {
    const intro = '<p>Intro</p><p><img src="tree.png" alt=""></p><p>More intro.</p>';

    expect(removeExamplesFromHtml(`${intro}<p>Example 1:</p><pre>a</pre>`)).toBe(intro);
  });

  it('removes an image together with the example it belongs to', () => {
    expect(removeExamplesFromHtml('<p>Intro</p><p><strong class="example">Example 1:</strong></p><img src="ex1.png" alt=""><pre>a</pre><p>After.</p>'))
      .toBe('<p>Intro</p><p>After.</p>');
  });

  it('stops at "Follow up:" (no hyphen), so the follow-up is kept', () => {
    expect(removeExamplesFromHtml('<p>Intro</p><p>Example 1:</p><pre>a</pre><p>Follow up:</p>')).toBe('<p>Intro</p><p>Follow up:</p>');
  });

  it('stops at a Follow-up that stands in the paragraph of its heading, with no Constraints before it', () => {
    const followUp = '<p><strong>Follow-up:</strong>Can you come up with an algorithm that is less than <code>O(n<sup>2</sup>)</code>&nbsp;time complexity?</p>';

    expect(removeExamplesFromHtml(`<p>Intro</p><p>Example 1:</p><pre>a</pre>${followUp}`)).toBe(`<p>Intro</p>${followUp}`);
  });

  it('never cuts on to the end of the description: what follows the examples is kept without a heading', () => {
    expect(removeExamplesFromHtml('<p>Intro</p><p>Example 1:</p><pre>a</pre><p>The answer is unique.</p>'))
      .toBe('<p>Intro</p><p>The answer is unique.</p>');
  });

  it('removes examples that are the last of the description', () => {
    expect(removeExamplesFromHtml('<p>Intro</p><p>Example 1:</p><pre>a</pre>')).toBe('<p>Intro</p>');
  });

  it.each([
    ['a code block', '<pre><strong>Input:</strong> nums = [1]\n<strong>Output:</strong> 1</pre>'],
    ['a paragraph', '<p><strong>Input:</strong> nums = [1]</p><p><strong>Output:</strong> 1</p>'],
  ])('removes an example without a heading: %s that starts with "Input:"', (_, example) => {
    expect(removeExamplesFromHtml(`<p>Intro</p>${example}<p>After.</p>`)).toBe('<p>Intro</p><p>After.</p>');
  });

  it('removes every section of examples, not only the first', () => {
    const note = '<p><strong>Note:</strong> the list is not sorted.</p>';
    const constraints = '<p><strong>Constraints:</strong></p>';

    expect(removeExamplesFromHtml(`<p>Intro</p><p>Example 1:</p><pre>a</pre>${note}<p>Example 2:</p><pre>b</pre>${constraints}`))
      .toBe(`<p>Intro</p>${note}${constraints}`);
  });

  it('takes what stands between the parts of one example as part of it: a picture, an empty paragraph, an explanation', () => {
    const html = '<p>Example 1:</p><pre>a</pre><p><img src="ex1.png" alt=""></p><p></p><pre><strong>Output:</strong> 1</pre>'
      + '<p><strong>Explanation:</strong> because.</p><p><strong>Constraints:</strong></p>';

    expect(removeExamplesFromHtml(html)).toBe('<p><strong>Constraints:</strong></p>');
  });

  it.each([
    ['a heading in <b>', '<p><b>Example 1:</b></p>'],
    ['a no-break space in it and spaces around it', '<p> <strong class="example">Example&nbsp;1:</strong> </p>'],
    ['no number and no colon', '<p>Example</p>'],
    ['a number and no colon', '<p>Example 2</p>'],
    ['text after it in the same paragraph', '<p><strong>Example 1:</strong> the tree above</p>'],
  ])('knows %s as an example heading', (_, heading) => {
    expect(removeExamplesFromHtml(`<p>Intro</p>${heading}<pre>a</pre><p>After.</p>`)).toBe('<p>Intro</p><p>After.</p>');
  });

  it('does not take a paragraph that starts like a heading for one when no colon follows the number', () => {
    const html = '<p>Example 1 is the base case.</p><pre>a</pre>';

    expect(removeExamplesFromHtml(html)).toBe(html);
  });

  // Never on to the end of the description over a missing closing tag either
  it('does not cut over a code block that is not closed', () => {
    expect(removeExamplesFromHtml('<p>Intro</p><p>Example 1:</p><pre>a</pre><p>Example 2:</p><pre>b<p>After.</p>'))
      .toBe('<p>Intro</p><pre>b<p>After.</p>');
  });

  it('reads the tags whatever their case', () => {
    expect(removeExamplesFromHtml('<P>Intro</P><P><STRONG>Example 1:</STRONG></P><PRE>a</PRE><P>After.</P>'))
      .toBe('<P>Intro</P><P>After.</P>');
  });

  // A section runs from its heading to the heading of the section after it, whatever stands between the two
  it('removes an explanation that stands in a list after the code block of its example', () => {
    const constraints = '<p><strong class="example">Constraints:</strong></p><ul><li><code>1 &lt;= nums.length &lt;= 100</code></li></ul>';
    const html = '<p>Intro</p><p><strong class="example">Example 1:</strong></p><pre><strong>Input:</strong> nums = [1,5,0,3,5]</pre>'
      + '<p><strong class="example">Explanation:</strong> </p><ul><li>In the first operation, choose x = 1.</li>'
      + '<li>In the second operation, choose x = 2.</li></ul>' + constraints;

    expect(removeExamplesFromHtml(html)).toBe(`<p>Intro</p>${constraints}`);
  });

  it('removes a paragraph that stands between the examples and the next section heading with them', () => {
    expect(removeExamplesFromHtml('<p>Intro</p><p>Example 1:</p><pre>a</pre><p>In the picture above, the answer is 2.</p><p>Constraints:</p>'))
      .toBe('<p>Intro</p><p>Constraints:</p>');
  });

  it('stops at a section heading whatever its name, also at one no list of names has, like Clarification', () => {
    const clarification = '<p><strong>Clarification:</strong> The input can be empty.</p>';

    expect(removeExamplesFromHtml(`<p>Intro</p><p>Example 1:</p><pre>a</pre>${clarification}<p>Example 2:</p><pre>b</pre><p>Constraints:</p>`))
      .toBe(`<p>Intro</p>${clarification}<p>Constraints:</p>`);
  });

  it('stops at a section heading that has no colon when it is bold', () => {
    const rest = '<p><strong>Constraints</strong></p><ul><li><code>1 &lt;= n &lt;= 100</code></li></ul><p>Follow-up: In one pass?</p>';

    expect(removeExamplesFromHtml(`<p>Intro</p><p>Example 1:</p><pre>a</pre>${rest}`)).toBe(`<p>Intro</p>${rest}`);
  });

  // KNOWN QUIRK (pinned, not endorsed): a heading without a colon that is not bold is no heading, where the code at HEAD
  // stopped at the plain word "Constraints" too. Bold words alone are no sentence; plain words can be one (P2-21).
  it('does not stop at a heading without a colon when it is not bold', () => {
    expect(removeExamplesFromHtml('<p>Intro</p><p>Example 1:</p><pre>a</pre><p>Constraints</p><ul><li><code>1 &lt;= n &lt;= 100</code></li></ul><p>Follow-up: In one pass?</p>'))
      .toBe('<p>Intro</p><p>Follow-up: In one pass?</p>');
  });

  it('does not take a short paragraph for a heading: with no heading after the examples, everything after them stays', () => {
    const html = '<p>Intro</p><p>Example 1:</p><pre>a</pre><p>Here the answer is unique, because the values differ.</p><p>The answer is unique</p>';

    expect(removeExamplesFromHtml(html)).toBe('<p>Intro</p><p>Here the answer is unique, because the values differ.</p><p>The answer is unique</p>');
  });

  it.each([
    // With nested lists, and no section heading after it: the list is what the example is made of
    ['a list, nested ones included, after the parts of an example',
      '<p><strong class="example">Explanation:</strong> </p><ul><li>First.</li><li>Second:<ul><li>nested</li></ul></li></ul>'],
    ['a list that is the whole example', '<ul><li>Input: nums = [1]</li><li>Output: 1</li></ul>'],
    ['a table', '<table><tr><td>a</td><td>b</td></tr></table>'],
    ['a picture in a paragraph of its own, the last block of the example', '<p><img src="ex.png" alt=""></p>'],
  ])('removes %s', (_, content) => {
    expect(removeExamplesFromHtml(`<p>Intro</p><p>Example 1:</p>${content}`)).toBe('<p>Intro</p>');
  });

  it('does not take a list that is not closed for part of the example', () => {
    const rest = '<ul><li>because.</li><p>After.</p>';

    expect(removeExamplesFromHtml(`<p>Intro</p><p>Example 1:</p><pre>a</pre>${rest}`)).toBe(`<p>Intro</p>${rest}`);
  });

  // KNOWN QUIRK (pinned, not endorsed): what stands between the examples and the heading of the section after them is
  // removed with them, as it was before P0-8a — a list that has no heading of its own is lost then. A heading is known
  // by its form, and an unlabelled list cannot be told from the list of an explanation (P2-21).
  it('removes a list without a heading that stands between the examples and a section heading', () => {
    expect(removeExamplesFromHtml('<p>Intro</p><p>Example 1:</p><pre>a</pre><ul><li>1 &lt;= n &lt;= 100</li></ul><p>Follow-up: In one pass?</p>'))
      .toBe('<p>Intro</p><p>Follow-up: In one pass?</p>');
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

  // Before P0-8a: "Example 1:" anywhere in a line started the section, so a line that only referred to an example
  // was dropped with every line up to the next heading
  it('keeps a line that only mentions "Example 1:"', () => {
    const text = 'As in Example 1: the answer is unique.\nThis line is no example.\nConstraints:\nx';

    expect(removeExamples(text)).toBe(text);
  });

  // Before P0-8a the section ended after 50 lines whatever followed
  it('keeps every line that follows a heading and is no example', () => {
    const lines = Array.from({ length: 55 }, (_, i) => `line ${i + 1}`);

    expect(removeExamples(['Example 1:', ...lines].join('\n'))).toBe(lines.join('\n'));
  });

  it('removes a long example whole', () => {
    const example = Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? `Input: ${i}` : `Output: ${i}`));

    expect(removeExamples(['Intro', 'Example 1:', ...example, 'Constraints:', 'x'].join('\n'))).toBe('Intro\nConstraints:\nx');
  });

  it('removes an example without a heading: lines that start with "Input:"', () => {
    expect(removeExamples('Intro\nInput: nums = [1]\nOutput: 1\nAfter')).toBe('Intro\nAfter');
  });

  it('takes the blank lines after an example with it, and leaves one before its heading', () => {
    expect(removeExamples('Intro\n\nExample 1:\nInput: nums = [1]\n\nAfter')).toBe('Intro\n\nAfter');
  });

  it('ends an example without a heading before the next heading, which begins a section of its own', () => {
    const html = '<p>Intro</p><pre>Input: a</pre><p>Example 1:</p><pre>Input: b</pre><p>In the picture above.</p><p>Constraints:</p>';

    expect(removeExamplesFromHtml(html)).toBe('<p>Intro</p><p>Constraints:</p>');
  });

  it('takes a code block and a picture after a heading as part of the example', () => {
    const example = ['Example 1:', `${CODE_BLOCK}0${CODE_BLOCK}`, '[image: leetcode.com/ex1.png]', `${CODE_BLOCK}1${CODE_BLOCK}`];

    expect(removeExamples(['Intro', ...example, 'After'].join('\n'))).toBe('Intro\nAfter');
  });

  it.each(['Example', 'Examples:', 'Example 2', 'Example 1: nums = [1]'])('knows "%s" as a heading', (heading) => {
    expect(removeExamples(`${heading}\nInput: nums = [1]\nAfter`)).toBe('After');
  });

  it('removes the lines between an example and the section heading after it, and stops at one whatever its name', () => {
    const text = 'Intro\nExample 1:\nInput: x\nA tree is printed here, above the rest.\nClarification: the input can be empty\nExample 2:\nInput: y\nConstraints:\nz';

    expect(removeExamples(text)).toBe('Intro\nClarification: the input can be empty\nConstraints:\nz');
  });

  // Text has no bold words to tell a heading by: without a colon, a short line is no heading
  it('knows a heading in text only by its colon', () => {
    expect(removeExamples('Intro\nExample 1:\nInput: x\nx = 1\nNote\nThe input can be empty.\nz'))
      .toBe('Intro\nx = 1\nNote\nThe input can be empty.\nz');
  });

  // KNOWN QUIRK (pinned, not endorsed): a line inside the examples that reads as the label of a section ends the cut, so
  // the rest of that example stays. A heading is known by its form, to spare one whose name is new (P2-21).
  it('stops at a line inside the examples that reads as a label, and the rest of that example stays', () => {
    expect(removeExamples('Intro\nExample 1:\nInput: x\nStep 1: choose x = 1.\nand so the answer is 2.\nExample 2:\nInput: y\nConstraints:\nz'))
      .toBe('Intro\nStep 1: choose x = 1.\nand so the answer is 2.\nConstraints:\nz');
  });

  it('keeps a line that starts like a heading but is a sentence', () => {
    const text = 'Example 1 is the base case.\nThe list can be empty.\nAfter';

    expect(removeExamples(text)).toBe(text);
  });
});

// In `htmlToText` the removal runs twice, on the HTML and on the text; the second one catches a heading that only the
// text shows: here the HTML spells "Example" with a numeric reference, and its code block is no example by its own text
describe('htmlToText: the examples', () => {
  // Before P0-8a the paragraph was removed with every line up to the next heading, by the removal on the HTML
  it('keeps a paragraph that only mentions an example', () => {
    expect(htmlToText('<p>As in Example 1: the answer is unique.</p><p>Constraints:</p>'))
      .toBe('As in Example 1: the answer is unique.\n\nConstraints:');
  });

  it('removes an example whose heading only the text shows, with its code block', () => {
    expect(htmlToText('<p>Intro</p><p>Exam&#112;le 1:</p><pre>a tree</pre><p>After.</p>')).toBe('Intro\n\nAfter.');
  });

  it('removes an explanation in a list and leaves the list of the Constraints', () => {
    const html = '<p>Intro</p><p><strong class="example">Example 1:</strong></p><pre><strong>Input:</strong> nums = [1,5,0,3,5]</pre>'
      + '<p><strong class="example">Explanation:</strong> </p><ul><li>In the first operation, choose x = 1.</li></ul>'
      + '<p><strong class="example">Constraints:</strong></p><ul><li><code>1 &lt;= nums.length &lt;= 100</code></li></ul>';

    expect(htmlToText(html)).toBe("Intro\n\nConstraints:\n\n• '1 <= nums.length <= 100'");
  });
});
