import { describe, expect, it } from 'vitest';
import { htmlToText } from '../../../text/html';
import { twoSumQuestion } from '../fixtures';
// A description as LeetCode sent it (problem 175); copied byte for byte, see leetcodeCrawler.network.test.ts
import sqlProblem from '../responses/combine-two-tables.json';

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

  it('renders <pre> blocks that survive (no Examples heading) as lines indented by four spaces', () => {
    const text = htmlToText('<p>Return the answer.</p><pre>a + b\n  c</pre>');

    expect(text).toBe('Return the answer.\n\n    a + b\n      c');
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

  // Pinned against the code before P0-7a: a description with none of the defects comes out as before
  it('returns an ordinary description line by line as it always did', () => {
    expect(htmlToText(twoSumQuestion.content).split('\n')).toEqual([
      "Given an array of integers 'nums' and an integer 'target', return indices of the two numbers such that they add up to 'target'.",
      '',
      'You may assume that each input would have exactly one solution, and you may not use the same element twice.',
      '',
      'You can return the answer in any order.',
      '',
      'Constraints:',
      '',
      "• '2 <= nums.length <= 10^4'",
      '',
      "• '-10^9 <= nums[i] <= 10^9'",
      '',
      '• Only one valid answer exists.',
      '',
      "Follow-up: Can you come up with an algorithm that is less than 'O(n^2)' time complexity?",
    ]);
  });
});

// Before P0-7a: one long chain of replaces that knew ten names, `&#39;` and decimal references only
describe('htmlToText: entities', () => {
  // The entities the investigation of 2026-11-28 found undecoded, and the numeric forms
  it.each([
    ['a hexadecimal numeric reference', 'It&#x27;s here.', "It's here."],
    ['a hexadecimal reference with a capital X', 'a &#X2192; b', 'a → b'],
    ['a decimal numeric reference', '&#39;', "'"],
    ['a numeric reference outside the Basic Multilingual Plane', '&#128512;', '😀'],
    ['&hellip;', 'Wait&hellip; what?', 'Wait… what?'],
    ['&minus;', '5&minus;3', '5−3'],
    ['&ndash;', '2020&ndash;2021', '2020–2021'],
    ['&mdash;', 'a&mdash;b', 'a—b'],
    ['&rarr;', 'a &rarr; b', 'a → b'],
    ['&isin;', 'x &isin; S', 'x ∈ S'],
  ])('decodes %s', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  it('decodes &apos;, which HTML 4.01 does not have but HTML 5 and XML do', () => {
    expect(htmlToText('it&apos;s')).toBe("it's");
  });

  it.each([
    ['&lt;', 'a &lt;= b', 'a <= b'],
    ['&gt;', 'a &gt;= b', 'a >= b'],
    ['&amp;', '&amp;', '&'],
    ['&quot;', '&quot;x&quot;', '"x"'],
    ['&#39;', '&#39;', "'"],
    ['&nbsp;', 'a&nbsp;b', 'a b'],
    ['&times;', '2&times;3', '2×3'],
    ['&divide;', '6&divide;2', '6÷2'],
    ['&le;', 'a&le;b', 'a<=b'],
    ['&ge;', 'a&ge;b', 'a>=b'],
    ['&ne;', 'a&ne;b', 'a!=b'],
  ])('still decodes %s as before', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  // The table is the named-entity set of HTML 4.01: one row per group, names followed by what they decode to
  it.each([
    ['Latin-1 signs', '&brvbar;&cent;&pound;&yen;&sect;&copy;&reg;&deg;&plusmn;&sup2;&micro;&para;&frac12;', '¦¢£¥§©®°±²µ¶½'],
    ['Latin-1 letters', '&Agrave;&Eacute;&ntilde;&ccedil;&ETH;&times;&Oslash;&aacute;&eacute;&uuml;&yuml;', 'ÀÉñçÐ×Øáéüÿ'],
    ['Greek letters', '&Alpha;&Delta;&Pi;&Sigma;&Omega;&alpha;&pi;&sigmaf;&omega;&thetasym;&piv;', 'ΑΔΠΣΩαπςωϑϖ'],
    ['punctuation', '&ndash;&mdash;&lsquo;&rsquo;&ldquo;&rdquo;&dagger;&Dagger;&bull;&hellip;&permil;&prime;&Prime;&lsaquo;&rsaquo;&oline;&frasl;&euro;', '–—‘’“”†‡•…‰′″‹›‾⁄€'],
    ['letterlike symbols', '&fnof;&image;&weierp;&real;&trade;&alefsym;', 'ƒℑ℘ℜ™ℵ'],
    ['Latin extended-B and modifier letters', '&OElig;&oelig;&Scaron;&scaron;&Yuml;&circ;&tilde;', 'ŒœŠšŸˆ˜'],
    ['arrows', '&larr;&uarr;&rarr;&darr;&harr;&crarr;&lArr;&uArr;&rArr;&dArr;&hArr;', '←↑→↓↔↵⇐⇑⇒⇓⇔'],
    // Wrapped in letters: the cleanup trims spaces from the ends of the text
    ['spaces and marks', 'x&ensp;&emsp;&thinsp;&zwnj;&zwj;&lrm;&rlm;x', 'x' + String.fromCodePoint(0x2002, 0x2003, 0x2009, 0x200c, 0x200d, 0x200e, 0x200f) + 'x'],
    ['mathematical operators', '&forall;&part;&exist;&empty;&nabla;&isin;&notin;&ni;&prod;&sum;&minus;&lowast;&radic;&prop;&infin;&ang;&and;&or;&cap;&cup;&int;&there4;&sim;&cong;&asymp;&ne;&equiv;&le;&ge;&sub;&sup;&nsub;&sube;&supe;&oplus;&otimes;&perp;&sdot;', '∀∂∃∅∇∈∉∋∏∑−∗√∝∞∠∧∨∩∪∫∴∼≅≈!=≡<=>=⊂⊃⊄⊆⊇⊕⊗⊥⋅'],
    ['technical symbols and shapes', '&lceil;&rceil;&lfloor;&rfloor;&lang;&rang;&loz;&spades;&clubs;&hearts;&diams;', '⌈⌉⌊⌋⟨⟩◊♠♣♥♦'],
  ])('decodes the %s of that set', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  it('decodes once: the text an entity decodes to is not decoded again', () => {
    expect(htmlToText('&amp;lt; &amp;#8203;')).toBe('&lt; &#8203;');
  });

  it.each([
    ['an unknown name', '&foobar;'],
    ['a name that every object has as a property', '&constructor;'],
    ['a reference without its semicolon', '&#39 &nbsp'],
    ['a reference without a number', '&#; &#x;'],
    ['a bare ampersand', 'a & b'],
  ])('leaves %s as written', (_, html) => {
    expect(htmlToText(html)).toBe(html);
  });

  // As in a browser: such a number is no character
  it.each([
    ['zero', '&#0;'],
    ['a surrogate', '&#xD800;'],
    ['one beyond the last code point', '&#x110000;'],
  ])('decodes a reference to %s as the replacement character', (_, html) => {
    expect(htmlToText(html)).toBe('�');
  });
});

describe('htmlToText: whitespace', () => {
  // LeetCode separates paragraphs by empty ones (`<p>&nbsp;</p>`); the blank lines between could stay
  it.each([
    ['an empty paragraph', '<p>one.</p>\n<p>&nbsp;</p>\n<p>two.</p>'],
    ['a paragraph of spaces and tabs', '<p>one.</p>\n \n\t\n<p>two.</p>'],
    ['three line breaks', '<p>one.</p>\n\n\n\n<p>two.</p>'],
    ['CRLF line endings', '<p>one.</p>\r\n<p>&nbsp;</p>\r\n<p>two.</p>'],
    ['a lone CR', '<p>one.</p>\r<p>&nbsp;</p>\r<p>two.</p>'],
  ])('leaves one blank line between two paragraphs around %s', (_, html) => {
    expect(htmlToText(html)).toBe('one.\n\ntwo.');
  });

  // U+200B: invisible in a browser, but it would sit in the docstring
  it('drops a zero-width space, raw or as a numeric reference', () => {
    expect(htmlToText('<p>a' + String.fromCharCode(0x200b) + 'b</p>')).toBe('ab');
    expect(htmlToText('<p>a&#8203;b</p>')).toBe('ab');
  });

  it('turns a carriage return written as a reference into a line break', () => {
    expect(htmlToText('<p>a&#13;b</p>')).toBe('a\nb');
  });

  it('treats a line that holds only a zero-width space as blank', () => {
    expect(htmlToText('<p>one.</p>\n<p>' + String.fromCharCode(0x200b) + '</p>\n<p>two.</p>')).toBe('one.\n\ntwo.');
  });
});

describe('htmlToText: code blocks', () => {
  it('keeps the spacing of every line, and leaves an empty line empty', () => {
    const text = htmlToText('<pre>a  +  b\n\n    c\n</pre>');

    expect(text).toBe('    a  +  b\n\n        c');
  });

  it('puts one blank line around a code block', () => {
    const text = htmlToText('<p>Before.</p>\n\n<pre>x = 1\n  y</pre>\n\n<p>After.</p>');

    expect(text).toBe('Before.\n\n    x = 1\n      y\n\nAfter.');
  });

  it('strips the tags and decodes the entities inside a code block', () => {
    const text = htmlToText('<pre><strong>Input:</strong> nums = [1, 2], target = &lt;= 10&#x2B;</pre>');

    expect(text).toBe('    Input: nums = [1, 2], target = <= 10+');
  });

  it('drops a zero-width space inside a code block too', () => {
    expect(htmlToText('<pre>a' + String.fromCharCode(0x200b) + 'b&#8203;c</pre>')).toBe('    abc');
  });

  it('leaves at most one blank line between two lines of a code block', () => {
    expect(htmlToText('<pre>a\n\n\n\n  b</pre>')).toBe('    a\n\n      b');
  });

  it('indents every line a reference to a line break creates', () => {
    expect(htmlToText('<pre>a&#10;b&#13;&#10;c&#13;d</pre>')).toBe('    a\n    b\n    c\n    d');
  });

  it('leaves one line break for a code block that holds nothing', () => {
    expect(htmlToText('<p>a</p><pre></pre><pre> </pre><p>b</p>')).toBe('a\n\nb');
  });

  it('gives a code block with CRLF line endings the same lines as one with LF', () => {
    expect(htmlToText('<pre>a\r\n  b\r\n</pre>')).toBe('    a\n      b');
  });

  // A code block stands in for a mark while the text around it is cleaned up, so nothing else may produce it
  it('drops a NUL character, and a reference to it decodes to the replacement character', () => {
    expect(htmlToText('<p>a\u0000b</p>')).toBe('ab');
    expect(htmlToText('<p>&#0;1&#0;</p>')).toBe('�1�');
  });
});

describe('htmlToText: a description LeetCode sent (problem 175)', () => {
  it('keeps its two schema tables aligned and leaves one blank line between the paragraphs', () => {
    const lines = htmlToText(sqlProblem.data.question.content).split('\n');

    expect(lines).toEqual([
      "Table: 'Person'",
      '',
      '    +-------------+---------+',
      '    | Column Name | Type    |',
      '    +-------------+---------+',
      '    | personId    | int     |',
      '    | lastName    | varchar |',
      '    | firstName   | varchar |',
      '    +-------------+---------+',
      '    personId is the primary key (column with unique values) for this table.',
      '    This table contains information about the ID of some persons and their first and last names.',
      '',
      "Table: 'Address'",
      '',
      '    +-------------+---------+',
      '    | Column Name | Type    |',
      '    +-------------+---------+',
      '    | addressId   | int     |',
      '    | personId    | int     |',
      '    | city        | varchar |',
      '    | state       | varchar |',
      '    +-------------+---------+',
      '    addressId is the primary key (column with unique values) for this table.',
      '    Each row of this table contains information about the city and state of one person with ID = PersonId.',
      '',
      "Write a solution to report the first name, last name, city, and state of each person in the 'Person' table. If the address of a 'personId' is not present in the 'Address' table, report 'null' instead.",
      '',
      'Return the result table in any order.',
      '',
      'The result format is in the following example.',
    ]);
  });
});
