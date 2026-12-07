import { describe, expect, it } from 'vitest';
import { htmlToText } from '../../../text/html';
import { twoSumQuestion } from '../fixtures';
// A description as LeetCode sent it (problem 175), captured on 2026-11-28; copied byte for byte from its source, as CLAUDE.md's "Network"
// convention asks (BACKLOG P2-299, P2-398): handoff/repro/text-pipeline/live/combine-two-tables.json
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
    // Wrapped in letters: the cleanup trims spaces from the ends of the text. Since P2-16 the spaces are plain ones, which the
    // cleanup collapses, and the marks are dropped (`htmlToText: characters a browser shows differently`)
    ['spaces and marks', 'x&ensp;&emsp;&thinsp;&zwnj;&zwj;&lrm;&rlm;x', 'x x'],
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
    // A name without its semicolon is decoded since P2-16 when a browser decodes it (`&nbsp` was here), and a number since P2-252
    ['a name without its semicolon that is no legacy name', '&hellip &euro &Yuml'],
    ['a reference without a number', '&#; &#x;'],
    ['a reference without a number, nor a semicolon', '&#xg &#a &#'],
    ['a bare ampersand', 'a & b'],
  ])('leaves %s as written', (_, html) => {
    expect(htmlToText(html)).toBe(html);
  });

  // P2-252, a human's decision: as in a browser, a numeric reference without its semicolon is decoded too. Its digits run as far as
  // they go, so the character after them is the first that is no digit of its base
  it.each([
    ['in decimal', 'it&#39s', "it's"],
    ['in hex', 'it&#x27s here', "it's here"],
    ['in hex with a capital X', 'a &#X2192 b', 'a → b'],
    ['at the end of the text', 'a&#33', 'a!'],
    ['before a letter that is no hex digit', '&#x41g', 'Ag'],
    ['whose hex digits take the letters after it', '&#x41bc', String.fromCodePoint(0x41bc)],
    ['before a semicolon-less name', '&#65&amp', 'A&'],
    ['in the Windows-1252 range', 'a&#150b', 'a–b'],
    ['that is no character', 'a&#0b&#xD800-&#1114112c', 'a�b�-�c'],
    ['inside a code block', '<pre>x&#61&#611</pre>', '    x=' + String.fromCodePoint(611)],
    ['in the address of an image', '<img src="a.png?x=1&#38y=2">', '[image: a.png?x=1&y=2]'],
  ])('decodes a numeric reference without its semicolon %s', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  it('takes the semicolon after the number with the reference, and only one', () => {
    expect(htmlToText('&#39;;&#x27;s')).toBe("';'s");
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

// P2-16, a human's decision per group: (1) a reference from 128 to 159 is the Windows-1252 character a browser shows; (2) a
// space-like character is a plain space, and the invisible marks are dropped as the zero-width space is; (3) U+2028 and U+2029
// end a line, and every other control character but tab is dropped; (4) a legacy name without its semicolon is decoded
describe('htmlToText: characters a browser shows differently', () => {
  const char = (code: number): string => String.fromCodePoint(code);

  // The oracle is the WHATWG Windows-1252 decoder of Node: where it gives a C1 control character (129, 141, 143, 144, 157),
  // group (3) drops it
  const windows1252 = new TextDecoder('windows-1252');
  const codes128to159 = Array.from({ length: 32 }, (_, index) => 128 + index);
  it.each(codes128to159)('decodes &#%i; as the Windows-1252 character a browser shows', (code) => {
    const shown = windows1252.decode(Uint8Array.of(code));
    const expected = shown.codePointAt(0)! < 0xa0 ? '' : shown;
    expect(htmlToText(`x&#${code};x`)).toBe(`x${expected}x`);
    expect(htmlToText(`x&#x${code.toString(16)};x`)).toBe(`x${expected}x`);
  });

  it('holds the oracle to the characters it is meant to give', () => {
    expect([128, 133, 150, 153, 159].map(code => windows1252.decode(Uint8Array.of(code))).join('')).toBe('€…–™Ÿ');
    expect(htmlToText('a&#150;b&#128;')).toBe('a–b€');
  });

  it('leaves a character beside that range as Unicode has it', () => {
    expect(htmlToText('x&#127;&#160;&#161;x')).toBe('x ¡x');
  });

  const spaces = [0xa0, ...Array.from({ length: 11 }, (_, index) => 0x2000 + index)];
  it.each(spaces.map(code => [code.toString(16).toUpperCase().padStart(4, '0'), code] as const))('turns U+%s, raw or as a reference, into a plain space', (_, code) => {
    expect(htmlToText(`a${char(code)}b`)).toBe('a b');
    expect(htmlToText(`a&#${code};b`)).toBe('a b');
  });

  it('turns the named space-like characters into plain spaces, which the cleanup collapses', () => {
    expect(htmlToText('a&ensp;b&emsp;c&thinsp;d&#xA0;&#160;e')).toBe('a b c d e');
  });

  it('leaves a blank line for a paragraph that holds only space-like characters', () => {
    expect(htmlToText('<p>one.</p>\n<p>&ensp;&#xA0;</p>\n<p>two.</p>')).toBe('one.\n\ntwo.');
  });

  it('keeps the space-like characters of a code block as plain spaces, its spacing kept', () => {
    expect(htmlToText('<pre>a&#160;&#160;b' + char(0x2003) + 'c</pre>')).toBe('    a  b c');
  });

  it('leaves a space-like character outside the range the decision names as it is', () => {
    expect(htmlToText('a' + char(0x202f) + 'b')).toBe('a' + char(0x202f) + 'b');
  });

  it.each([
    ['&zwnj;', 0x200c], ['&zwj;', 0x200d], ['&lrm;', 0x200e], ['&rlm;', 0x200f],
  ])('drops %s, named, raw or as a reference', (name, code) => {
    expect(htmlToText(`a${name}b`)).toBe('ab');
    expect(htmlToText(`a${char(code)}b`)).toBe('ab');
    expect(htmlToText(`a&#x${code.toString(16)};b`)).toBe('ab');
  });

  it.each([
    ['U+2028', 0x2028], ['U+2029', 0x2029],
  ])('ends a line at %s, raw or as a reference', (_, code) => {
    expect(htmlToText(`a${char(code)}b`)).toBe('a\nb');
    expect(htmlToText(`a&#${code};b`)).toBe('a\nb');
    expect(htmlToText(`<pre>a${char(code)}b</pre>`)).toBe('    a\n    b');
  });

  const controls = [0x01, 0x08, 0x0b, 0x0c, 0x0e, 0x1b, 0x1f, 0x7f, 0x80, 0x85, 0x9f];
  it.each(controls)('drops the control character %i, raw, as a reference too when it is no Windows-1252 one', (code) => {
    expect(htmlToText(`a${char(code)}b`)).toBe('ab');
    expect(htmlToText(`<pre>a${char(code)}b</pre>`)).toBe('    ab');
    if (code < 0x80) {
      expect(htmlToText(`a&#${code};b`)).toBe('ab');
    }
  });

  it('keeps a tab: the cleanup makes it a space outside a code block, and a code block keeps it', () => {
    expect(htmlToText('a\tb')).toBe('a b');
    expect(htmlToText('<pre>a\tb&#9;c</pre>')).toBe('    a\tb\tc');
  });

  it.each([
    ['&amp', 'a &amp b', 'a & b'],
    ['&lt and &gt', '1 &lt 2 &gt 0', '1 < 2 > 0'],
    ['&quot', '&quotx&quot', '"x"'],
    ['&nbsp', 'a&nbspb', 'a b'],
    ['&copy and &reg', '&copy &reg', '© ®'],
    ['a Latin-1 letter', '&eacute&Ntilde&yuml', 'éÑÿ'],
    ['the uppercase names', '&AMP &LT &GT &QUOT &COPY &REG', '& < > " © ®'],
    ['a legacy name before letters or digits', '&copy2024 &ampx', '©2024 &x'],
    ['a legacy name at the start of a longer name', '&notin &copyright &part', '¬in ©right &part'],
  ])('decodes %s without its semicolon, as a browser does', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  // With its semicolon a name is decoded whole or not at all: the legacy rule is for names without one. So an HTML5 name the
  // table of HTML 4.01 lacks stays as written, not cut after its legacy start (`&parallel;` is no paragraph sign and `llel;`)
  it.each([
    ['an HTML5 name that starts with a legacy name', '&parallel; &ltimes; &gtrsim; &notni; &copysr; &timesb;'],
    ['an unknown name that starts with a legacy name', '&notit;'],
  ])('leaves %s with its semicolon as written', (_, html) => {
    expect(htmlToText(html)).toBe(html);
  });

  // The address of an image is the value of an attribute, where a browser decodes a legacy name without its semicolon only
  // as a whole name, and not before `=`
  it.each([
    ['a query whose names are legacy names', '<img src="a.png?x=1&copy=2&para=3&not=4">', '[image: a.png?x=1&copy=2&para=3&not=4]'],
    ['a legacy name before letters', '<img src="a.png?a&ampx=1&hellip">', '[image: a.png?a&ampx=1&hellip]'],
    ['a whole legacy name, and references with their semicolon', '<img src="a.png?x=&lt&amp;y=&para;&#38;">', '[image: a.png?x=<&y=¶&]'],
    ['an ampersand the decoding gives', '<img src="a.png?q=&amp;lt;">', '[image: a.png?q=&lt;]'],
    ['a comparison the decoding gives', '<img src="a&lt;b&gt;c">', '[image: a<b>c]'],
    ['a less-than sign, the text after it kept', '<img src="x?q=&lt;1"><p>Next paragraph</p>', '[image: x?q=<1]\nNext paragraph'],
  ])('decodes the address of an image by the rule of an attribute: %s', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  it('still decodes the whole name when it has its semicolon, and the uppercase names with it too', () => {
    expect(htmlToText('&notin; &part; &copy;')).toBe('∉ ∂ ©');
    expect(htmlToText('&AMP;&LT;&GT;&QUOT;&COPY;&REG;')).toBe('&<>"©®');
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

// P2-19. Before it these tags were removed like inline ones: `<div>a</div><div>b</div>` gave `ab`
describe('htmlToText: block-level tags', () => {
  it.each([
    ['<div>', 'x<div>a</div>y', 'x\na\ny'],
    ['<div> with attributes', 'x<div class="c">a</div>y', 'x\na\ny'],
    ['<blockquote>', 'x<blockquote>a</blockquote>y', 'x\na\ny'],
    ['<h1>', 'x<h1>a</h1>y', 'x\na\ny'],
    ['<h2>', 'x<h2>a</h2>y', 'x\na\ny'],
    ['<h3>', 'x<h3>a</h3>y', 'x\na\ny'],
    ['<h4>', 'x<h4>a</h4>y', 'x\na\ny'],
    ['<h5>', 'x<h5>a</h5>y', 'x\na\ny'],
    ['<h6>', 'x<h6>a</h6>y', 'x\na\ny'],
    ['an uppercase tag', 'x<H3>a</H3>y', 'x\na\ny'],
  ])('ends the line before and after %s', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  it.each([
    ['<hr>', 'a<hr>b'],
    ['<hr/>', 'a<hr/>b'],
    ['<hr /> with attributes', 'a<hr class="c" />b'],
  ])('ends the line at %s', (_, html) => {
    expect(htmlToText(html)).toBe('a\nb');
  });

  it.each([
    ['two divisions in a row', '<div>a</div><div>b</div>'],
    ['two divisions with line breaks between', '<div>a</div>\n\n<div>b</div>'],
    ['nested divisions', '<div><div>a</div></div>\n<div><h3>b</h3></div>'],
  ])('ends a line once at %s', (_, html) => {
    expect(htmlToText(html)).toBe('a\nb');
  });

  // Tags that only start like one of the block-level tags are none of them
  it.each([
    ['<header>', 'a<header>b</header>c'],
    ['<h7>', 'a<h7>b</h7>c'],
    ['<hrx>', 'a<hrx>b'],
    ['<divx>', 'a<divx>b</divx>c'],
  ])('leaves %s inline', (_, html) => {
    expect(htmlToText(html)).toBe(html.replace(/<[^>]+>/g, ''));
  });

  it.each([
    ['an unordered list', '<ul><li><p>one</p></li><li><p>two</p></li></ul>', '• one\n\n• two'],
    ['an ordered list', '<ol><li><p>one</p></li></ol>', '1. one'],
    ['a list with whitespace around the paragraph', '<ul>\n\t<li>\n\t\t<p class="x">one</p>\n\t</li>\n</ul>', '• one'],
    ['a list of uppercase tags', '<UL><LI><p>one</p></LI></UL>', '• one'],
    ['a list item with attributes', '<ul><li class="x"><p>one</p></li></ul>', '• one'],
  ])('keeps a paragraph that is the whole content of a list item on the line of its marker, in %s', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  it('leaves one blank line between a code block and a division after it', () => {
    expect(htmlToText('<pre>x</pre><div>a</div>')).toBe('    x\n\na');
  });

  it('keeps only the first of two paragraphs of a list item on the line of its marker', () => {
    expect(htmlToText('<ul><li><p>one</p><p>two</p></li></ul>')).toBe('• one\n\ntwo');
  });

  // P2-251: a division, a block quote or a heading as the content of a list item stays on its marker's line too
  it.each([
    ['a division', '<ul><li><div>one</div></li><li><div class="x">two</div></li></ul>', '• one\n\n• two'],
    ['a block quote', '<ol><li><blockquote>one</blockquote></li></ol>', '1. one'],
    ['a heading', '<ul><li>\n\t<h3>one</h3>\n</li></ul>', '• one'],
    ['each heading level', '<ul><li><h1>a</h1></li><li><h6>b</h6></li></ul>', '• a\n\n• b'],
    ['a run of nested divisions', '<ul><li><div><div>one</div></div></li></ul>', '• one'],
    ['a division in uppercase', '<UL><LI><DIV>one</DIV></LI></UL>', '• one'],
  ])('keeps %s that is the whole content of a list item on the line of its marker', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  // P2-254: the same tags self-closing, which the block-level step below takes too — it would end the line at a division, a
  // block quote or a heading, and the marker stay alone; a paragraph's was removed at the end. Written with a space or with
  // attributes before its slash it was taken already, by the attributes; written tight, `<div/>`, it was not: those rows were
  // red before it
  it.each([
    ['a division, <div/>', '<ul><li><div/>one</li></ul>', '• one'],
    ['a block quote, <blockquote/>', '<ol><li><blockquote/>one</li></ol>', '1. one'],
    ['a block quote with a space before its slash, <blockquote />', '<ol><li><blockquote />one</li></ol>', '1. one'],
    ['a heading, <h3/>', '<ul><li><h3/>one</li></ul>', '• one'],
    ['a heading with attributes, <h3 class="x"/>', '<ul><li>\n\t<h3 class="x"/>one\n</li></ul>', '• one'],
    ['a run of them', '<ul><li><div/> <p/><blockquote/>one</li></ul>', '• one'],
    ['a division in uppercase, <DIV/>', '<UL><LI><DIV/>one</LI></UL>', '• one'],
  ])('keeps the content of a list item on the line of its marker after %s', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  // KNOWN QUIRK (pinned, not endorsed): the marker stays alone on its line, with its trailing space, as before P2-251; the
  // rows pin that a rule is not taken for the content of the item, self-closing or not
  it.each([
    ['<hr>', '<ul><li><hr>one</li></ul>'],
    ['<hr/>', '<ul><li><hr/>one</li></ul>'],
  ])('does not take a rule after a list item for its content', (_, html) => {
    expect(htmlToText(html)).toBe('• \none');
  });
});

// P2-251: the paragraph and line-break tags in uppercase, as their lowercase forms
describe('htmlToText: paragraphs and line breaks in any case', () => {
  it.each([
    ['<P> and </P>', '<P>a</P><P>b</P>', 'a\n\nb'],
    ['<P> with attributes', 'x<P CLASS="c">a</P>', 'x\na'],
    ['</P> alone', 'a</P>b', 'a\nb'],
    ['<BR>', 'a<BR>b', 'a\nb'],
    ['<BR/> and <Br />', 'a<BR/>b<Br />c', 'a\nb\nc'],
  ])('ends a line at %s', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });
});

// P2-254: the inline tags in any case, as every step around them takes its own. Before it `<CODE>x</CODE>` lost its quotes and
// `<SUP>2</SUP>` its `^`: the tags were removed at the end like any other, their text kept
describe('htmlToText: inline tags in any case', () => {
  // The last four steps keep the text between their tags, and the step that removes the tags left at the end gives the same
  // text for their rows here, which state the outcome alone (as the last four rows of "a tag whose name starts like another"
  // do); the table below shows what their flags change
  it.each([
    ['<CODE>', '<CODE>x</CODE>', "'x'"],
    ['<CODE> with attributes, each tag in a case of its own', '<CODE CLASS="k">x</code>', "'x'"],
    ['<SUP>', 'x<SUP>2</SUP>', 'x^2'],
    ['<SUB>', 'x<SUB>i</SUB>', 'x_i'],
    ['<STRONG>', '<STRONG>x</STRONG>', 'x'],
    ['<B>', '<B>x</B>', 'x'],
    ['<EM>', '<EM>x</EM>', 'x'],
    ['<I>', '<I>x</I>', 'x'],
  ])('takes %s as its lowercase form', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  // A `<` in the text between the tags that opens no tag no longer runs on into the closing tag: `< b</B>` was read as one
  // there, and was removed with it
  it.each([
    ['<STRONG>', '<STRONG>a < b</STRONG>', 'a < b'],
    ['<B>', '<B>a < b</B>', 'a < b'],
    ['<EM>', '<EM>a < b</EM>', 'a < b'],
    ['<I>', '<I>a < b</I>', 'a < b'],
  ])('keeps a < that opens no tag inside %s', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  // A tag inside the passage is still removed after the step, as before
  it('still removes a tag inside the passage', () => {
    expect(htmlToText('<B>a <span>b</B>')).toBe('a b');
  });
});

// P2-20. Before it each pattern below took any tag whose name starts with its own (`<p[^>]*>` took `<picture>`)
describe('htmlToText: a tag whose name starts like another', () => {
  it.each([
    ['<pre>', '<preview>a</preview><pre>b</pre>', 'a\n    b'],
    ['<code>', '<codex>a</codex> <code>b</code>', "a 'b'"],
    ['<sup>', '<super>a</super> 2<sup>3</sup>', 'a 2^3'],
    ['<sub>', '<subject>a</subject> x<sub>i</sub>', 'a x_i'],
    ['<p>', 'a<picture>b</picture>c<progress>d</progress>e', 'abcde'],
  ])('is not taken for %s', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  // The boundary is whitespace before the attributes: the tag itself with attributes is still taken
  it.each([
    ['<pre>', '<pre class="x">a</pre>', '    a'],
    ['<code>', '<code\tclass="x">a</code>', "'a'"],
    ['<sup>', '2<sup class="x">3</sup>', '2^3'],
    ['<sub>', 'x<sub\nclass="x">i</sub>', 'x_i'],
    ['<p>', 'a<p style="x">b</p>', 'a\nb'],
  ])('still takes %s with attributes', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  // These four patterns keep the text between the tags, and the tags are removed at the end anyway: the old patterns gave the
  // same text for these rows, which state the outcome alone
  it.each([
    ['<strong>', '<strongest>a</strongest> <strong>b</strong>', 'a b'],
    ['<b>', '<body><button>a</button> <b>b</b></body>', 'a b'],
    ['<em>', '<embed src="x"><em>b</em>', 'b'],
    ['<i>', '<ins>a</ins> <input value="x"><i>b</i>', 'a b'],
  ])('is removed with its text kept beside %s', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  // P2-412. Whether `<p/>` is a paragraph again is a human's to decide, P2-20's record having left it out (BACKLOG P2-476): these
  // two rows state what is today, and the first flips with that decision. The slash is no whitespace, so the tight tag is left for
  // the step that removes the tags at the end; with a space before its slash, as with an attribute, it ends the line as `<p>` does
  it('leaves <p/> inline: no paragraph since the boundary above (a human\'s to decide, BACKLOG P2-476)', () => {
    expect(htmlToText('<p/>a<p/>b')).toBe('ab');
  });

  it('ends a line at <p /> as at <p>', () => {
    expect(htmlToText('<p />a<p />b')).toBe('a\nb');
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

  // Not "Input:" here: a code block that starts with it is an example without a heading, which is removed
  // (P0-8a, `examples.test.ts`)
  it('strips the tags and decodes the entities inside a code block', () => {
    const text = htmlToText('<pre><strong>nums</strong> = [1, 2], target = &lt;= 10&#x2B;</pre>');

    expect(text).toBe('    nums = [1, 2], target = <= 10+');
  });

  // P2-17: inside a code block only what reads as a tag is removed — a name right after `<`, then attributes alone
  it.each([
    ['a comparison of two names', '<pre>if (a<b && c>d) return;</pre>', '    if (a<b && c>d) return;'],
    ['a comparison with spaces', '<pre>a < b and c > d</pre>', '    a < b and c > d'],
    ['a comparison of a number', '<pre>x<1 || y>2</pre>', '    x<1 || y>2'],
    ['a comparison beside a tag', '<pre><strong>a</strong><b || c>d</pre>', '    a<b || c>d'],
    ['an operator of two characters', '<pre>a<=b>=c</pre>', '    a<=b>=c'],
  ])('keeps %s inside a code block', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  it.each([
    ['<strong>', '<pre><strong>n</strong> = 1</pre>', '    n = 1'],
    ['<b> and <i>', '<pre><b>n</b> = <i>1</i></pre>', '    n = 1'],
    ['<br>, <br/> and <br />', '<pre>a<br>b<br/>c<br />d</pre>', '    abcd'],
    ['<sup> and <sub>', '<pre>2<sup>31</sup> x<sub>i</sub></pre>', '    231 xi'],
    ['a tag with attributes', '<pre><span class="x" data-a=\'1\' title=t hidden>n</span> = 1</pre>', '    n = 1'],
    ['an uppercase tag', '<pre><STRONG>n</STRONG> = 1</pre>', '    n = 1'],
    ['an HTML comment', '<pre>n<!-- a<b && c>d --> = 1</pre>', '    n = 1'],
  ])('removes %s inside a code block', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  // P2-250: what a browser does not show either, which the pattern before P2-17 removed
  it.each([
    ['a declaration', '<pre><!DOCTYPE html>n = 1</pre>', '    n = 1'],
    ['a declaration in lowercase', '<pre><!doctype html>n = 1</pre>', '    n = 1'],
    ['a declaration over two lines', '<pre><!DOCTYPE html\n  PUBLIC "x">n = 1</pre>', '    n = 1'],
    ['a processing instruction', '<pre><?xml version="1.0"?>n = 1</pre>', '    n = 1'],
    ['a tag whose attributes have no whitespace between them', '<pre><span class="a"id=\'b\'title="c">n</span> = 1</pre>', '    n = 1'],
  ])('removes %s inside a code block', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  it.each([
    ['a negation after a comparison', '<pre>if (a<!b && c>d) x;</pre>', '    if (a<!b && c>d) x;'],
    ['a declaration that runs past its line', '<pre>a<!b\nc>d</pre>', '    a<!b\n    c>d'],
    ['a question mark after a less-than sign on two lines', '<pre>a<?b\nc>d</pre>', '    a<?b\n    c>d'],
    ['a quote that is no value', '<pre>a<b "c">d</pre>', '    a<b "c">d'],
    ['a wildcard of a generic type', '<pre>Map<?, ?> m; Map<? extends K, ?> n;</pre>', '    Map<?, ?> m; Map<? extends K, ?> n;'],
  ])('keeps %s inside a code block', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
  });

  it.each([
    ['<PRE>', '<p>a</p><PRE>x  =  1\n  y</PRE><p>b</p>', 'a\n\n    x  =  1\n      y\n\nb'],
    ['<Pre> with attributes', '<Pre class="c">x</Pre>', '    x'],
  ])('takes %s for a code block', (_, html, expected) => {
    expect(htmlToText(html)).toBe(expected);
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

// P0-7b. Before it every list was a run of bullets, whatever its tags: an ordered list lost its numbers and a nested
// list its nesting.
describe('htmlToText: lists', () => {
  it('numbers the items of an ordered list', () => {
    const text = htmlToText([
      '<p>Basically, the deletion can be divided into two stages:</p>',
      '<ol>',
      '\t<li>Search for a node to remove.</li>',
      '\t<li>If the node is found, delete the node.</li>',
      '</ol>',
    ].join('\n'));

    expect(text).toBe([
      'Basically, the deletion can be divided into two stages:',
      '',
      '1. Search for a node to remove.',
      '',
      '2. If the node is found, delete the node.',
    ].join('\n'));
  });

  it.each([
    ['from 1 by default', '<ol><li>a</li></ol>', '1. a'],
    ['from its start attribute, in double quotes', '<ol start="5"><li>a</li><li>b</li></ol>', '5. a\n\n6. b'],
    ['from its start attribute, without quotes', '<ol start=5><li>a</li></ol>', '5. a'],
    ['from 1 when its start attribute is not a number', '<ol start="x"><li>a</li></ol>', '1. a'],
    ['from 1 again for the next ordered list', '<ol><li>a</li></ol><p>Between.</p><ol><li>b</li></ol>', '1. a\n\nBetween.\n\n1. b'],
    ['whatever the case of its tags', '<OL START="3"><LI>a</LI></OL>', '3. a'],
    ['from a negative start attribute', '<ol start=-2><li>a</li><li>b</li></ol>', '-2. a\n\n-1. b'],
  ])('numbers an ordered list %s', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  it.each([
    ['an ordered list nested in an unordered one', '<ul><li>one<ol><li>sub</li></ol></li></ul>', '• one\n\n  1. sub'],
    ['an unordered list nested in an ordered one, which counts on after it', '<ol><li>one<ul><li>sub</li></ul></li><li>two</li></ol>', '1. one\n\n  • sub\n\n2. two'],
  ])('gives an item of a nested list the marker of its own list: %s', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  it('indents the items of a nested list by two spaces per level', () => {
    const text = htmlToText([
      '<ul>',
      '\t<li>Arrays',
      '\t\t<ul>',
      '\t\t\t<li>One-dimensional</li>',
      '\t\t\t<li>Two-dimensional',
      '\t\t\t\t<ul>',
      '\t\t\t\t\t<li>Matrices</li>',
      '\t\t\t\t</ul>',
      '\t\t\t</li>',
      '\t\t</ul>',
      '\t</li>',
      '\t<li>Strings</li>',
      '</ul>',
    ].join('\n'));

    expect(text).toBe([
      '• Arrays',
      '',
      '  • One-dimensional',
      '',
      '  • Two-dimensional',
      '',
      '    • Matrices',
      '',
      '• Strings',
    ].join('\n'));
  });

  it('keeps the indentation of a nested list whose HTML has no line break between its tags', () => {
    expect(htmlToText('<ul><li>Arrays<ul><li>Matrices</li></ul></li><li>Strings</li></ul>')).toBe('• Arrays\n\n  • Matrices\n\n• Strings');
  });

  it('indents the items of a nested list that is never closed', () => {
    expect(htmlToText('<ul>\n\t<li>Arrays\n\t\t<ul>\n\t\t\t<li>Matrices</li>\n\t\t\t<li>Tables</li>')).toBe('• Arrays\n\n  • Matrices\n\n  • Tables');
  });

  it('numbers an item after a closing tag that closes no list', () => {
    expect(htmlToText('</ul><ol><li>a</li></ol>')).toBe('1. a');
  });

  // Before P0-7b an item began a line only where the HTML had a line break before it: here the items ran together
  it.each([
    ['in an unordered list', '<ul><li>a<li>b</ul>', '• a\n• b'],
    ['in an ordered list', '<ol><li>a<li>b</ol>', '1. a\n2. b'],
    ['after a tag that is no list tag', '<ul><li>a<span><li>b</span></ul>', '• a\n• b'],
    // P2-19: a division ends the line before and after it, so its line breaks are those of `<div>` too
    ['after a division', '<ul><li>a<div><li>b</div></ul>', '• a\n\n• b'],
  ])('starts every item on its own line %s, with neither a line break nor a closing tag before the next one', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  // As before: the items of an unordered list are bullets, closed or not
  it.each([
    ['without the closing tags of its items, which HTML allows', '<ul>\n<li>a\n<li>b\n</ul>', '• a\n\n• b'],
    ['with attributes on its items', '<ul>\n\t<li class="x">a</li>\n</ul>', '• a'],
  ])('keeps the bullets of an unordered list %s', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  // P2-412. A list tag written self-closing and tight — `<li/>`, `<ul/>`, `<ol/>`, and a closing one, `</li/>` — is the tag its form
  // without the slash is, as a browser opens an element at such a start tag; written with a space or with attributes before its
  // slash it was taken already, by the attributes. Before it the list step's pattern took no slash, nor did the `<li…>` the list-item
  // step opens with, and the tight form of each row but the control gave another text: `<ul><li/>one<li/>two</ul>` gave `onetwo`,
  // `<ul><li/><p>one</p></li></ul>` `one`, without its marker, and `</li/>` ended no line. An item of no open list is a bullet as an
  // item of an unordered list is, so the rows of `<ul/>` nest a list, whose indentation is the outer list's doing
  it.each([
    ['<li/>', '<ul><li/>one<li/>two</ul>', '<ul><li>one<li>two</ul>', '• one\n• two'],
    ['<li/> before a paragraph that is the content of its item', '<ul><li/><p>one</p></li></ul>', '<ul><li><p>one</p></li></ul>', '• one'],
    ['<ul/>', '<ul/><li>a<ol><li>b</li></ol></li></ul>', '<ul><li>a<ol><li>b</li></ol></li></ul>', '• a\n\n  1. b'],
    ['<ul/> nesting a list', '<ul><li>one<ul/><li>two</li></li></ul>', '<ul><li>one<ul><li>two</li></ul></li></ul>', '• one\n\n  • two'],
    ['<ol/>', '<ol/><li>a</li><li>b</li></ol>', '<ol><li>a</li><li>b</li></ol>', '1. a\n\n2. b'],
    // The closing tags: before it each was removed like any other tag, and a list after it nested in the one not closed
    ['</li/>', '<ul><li>a</li/><li>b</li></ul>', '<ul><li>a</li><li>b</li></ul>', '• a\n\n• b'],
    ['</ul/>', '<ul><li>a</li></ul/><ol><li>b</li></ol>', '<ul><li>a</li></ul><ol><li>b</li></ol>', '• a\n\n1. b'],
    ['</ol/>', '<ol><li>a</li></ol/><ul><li>b</li></ul>', '<ol><li>a</li></ol><ul><li>b</li></ul>', '1. a\n\n• b'],
    // With attributes before its slash it was taken already
    ['<ol start="3"/>', '<ol start="3"/><li>a</li></ol>', '<ol start="3"><li>a</li></ol>', '3. a'],
  ])('takes %s as its form without the slash', (_, tight, plain, text) => {
    expect(htmlToText(tight)).toBe(text);
    expect(htmlToText(plain)).toBe(text);
  });
});

// P0-7b. Before it the tags of a table were removed like any other, so its cells ran together.
describe('htmlToText: tables', () => {
  it('puts each row on its own line, its cells separated by " | "', () => {
    const text = htmlToText([
      '<p>The test cases:</p>',
      '<table class="test-cases">',
      '\t<thead>',
      '\t\t<tr>',
      '\t\t\t<th>nums</th>',
      '\t\t\t<th>target</th>',
      '\t\t</tr>',
      '\t</thead>',
      '\t<tbody>',
      '\t\t<tr>',
      '\t\t\t<td>[2, 7, 11, 15]</td>',
      '\t\t\t<td>9</td>',
      '\t\t</tr>',
      '\t\t<tr>',
      '\t\t\t<td>[3, 2, 4]</td>',
      '\t\t\t<td>6</td>',
      '\t\t</tr>',
      '\t</tbody>',
      '</table>',
      '<p>Return the indices.</p>',
    ].join('\n'));

    expect(text).toBe([
      'The test cases:',
      '',
      'nums | target',
      '[2, 7, 11, 15] | 9',
      '[3, 2, 4] | 6',
      '',
      'Return the indices.',
    ].join('\n'));
  });

  it('leaves the content of a cell to the steps that decode and convert it', () => {
    const text = htmlToText('<table><tr><td><code>n</code> &lt; 10<sup>4</sup></td><td><strong>yes</strong></td></tr></table>');

    expect(text).toBe("'n' < 10^4 | yes");
  });

  it.each([
    ['keeps an empty cell, so that the columns of its row stay in place', '<table><tr><td>a</td><td></td><td>c</td></tr></table>', 'a | | c'],
    ['keeps a cell whose closing tag is missing, as HTML allows', '<table><tr><td>a<td>b</tr></table>', 'a | b'],
    ['gives a caption a line of its own', '<table><caption>Scores</caption><tr><td>a</td></tr></table>', 'Scores\na'],
    ['keeps the text of a table that has no row', '<table>Just text</table>', 'Just text'],
    ['separates the cells whatever the case of the tags', '<TABLE><TR><TD>a</TD><TD>b</TD></TR></TABLE>', 'a | b'],
    ['keeps the text of a row that has no cell', '<table><tr>Just text</tr></table>', 'Just text'],
    ['leaves no line for a table that holds nothing', '<p>a</p><table></table><p>b</p>', 'a\n\nb'],
  ])('%s', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  // As before: the code block keeps its lines and its indentation, and nothing is appended to its last line
  it('gives a code block in a cell lines of its own; the other cells follow', () => {
    expect(htmlToText('<table><tr><td><pre>x\n  y</pre></td><td>b</td></tr></table>')).toBe('    x\n      y\nb');
  });

  // P2-19: a division in a cell ends a line as a paragraph there does (`table`); before, `<div>` was removed like an inline tag
  it('breaks a row at a division in a cell, as at a paragraph', () => {
    expect(htmlToText('<table><tr><td><div>a</div></td><td>b</td></tr></table>')).toBe('a\n| b');
    expect(htmlToText('<table><tr><td><p>a</p></td><td>b</td></tr></table>')).toBe('a\n| b');
  });
});

// P0-7b. Before it an image lost its address with its tag: nothing in the text said that there had been a picture.
describe('htmlToText: images', () => {
  // LeetCode's figure: a paragraph of its own, with the attributes LeetCode writes
  it('keeps the address of an image', () => {
    const text = htmlToText(
      '<p>Given the <code>root</code> of a binary tree:</p>\n' +
      '<p><img src="https://assets.leetcode.com/uploads/2021/03/12/tree.jpg" alt="A binary tree" style="width: 300px; height: 200px;" /></p>',
    );

    expect(text).toBe("Given the 'root' of a binary tree:\n\n[image: https://assets.leetcode.com/uploads/2021/03/12/tree.jpg]");
  });

  it('sets an image off from the text before and after it, and shows its address, not its alt text', () => {
    const text = htmlToText('<p>Swap <img src="a.png">and <img src=\'b.png\' alt="b, after the swap">then<img src=c.png>stop</p>');

    expect(text).toBe('Swap [image: a.png] and [image: b.png] then [image: c.png] stop');
  });

  it.each([
    ['between two paragraphs', '<p>Before.</p>\n<img src="a.png">\n<p>After.</p>', 'Before.\n\n[image: a.png]\n\nAfter.'],
    ['in a list item', '<ul>\n\t<li>See <img src="a.png"></li>\n</ul>', '• See [image: a.png]'],
    ['in a table cell', '<table><tr><td><img src="a.png"></td><td>b</td></tr></table>', '[image: a.png] | b'],
    // The italic passage starts at `<i` and runs to the next `</i>`: `<img …>` began one as well
    ['before an italic passage', '<p><img src="a.png"> x <i>italic</i></p>', '[image: a.png] x italic'],
  ])('keeps the address of an image %s', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  it.each([
    ['the case of its tag', '<IMG SRC="a.png">', '[image: a.png]'],
    // A line break inside the tag, and whitespace around the address
    ['a line break inside its tag', '<img\n  src="a.png"\n  alt="x">', '[image: a.png]'],
    ['whitespace around its address', '<img src=" a.png ">', '[image: a.png]'],
    // `srcset` is another attribute; only `src` is the address
    ['a srcset attribute before its address', '<img srcset="a.png 2x" src="a.png">', '[image: a.png]'],
  ])('reads the address of an image from %s', (_, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });

  it('decodes an entity in the address', () => {
    expect(htmlToText('<img src="https://example.org/a?x=1&amp;y=2">')).toBe('[image: https://example.org/a?x=1&y=2]');
  });

  // As before: such an image was removed without a trace
  it('leaves nothing for an image without an address', () => {
    expect(htmlToText('<p>a</p><p><img alt="x"></p><p>b</p>')).toBe('a\n\nb');
    expect(htmlToText('<p>a<img src="">b</p>')).toBe('ab');
  });
});

// BACKLOG P0-8b. The setting `leetcode.keepExamples` has the crawler call `htmlToText` with `keepExamples: true`,
// and neither removal runs: not the one on the HTML, not the one on the text
describe('htmlToText: keepExamples', () => {
  // The description of the README's demo, with what the default leaves out
  it('keeps the Examples section, as plain text, where the rest is', () => {
    expect(htmlToText(twoSumQuestion.content, { keepExamples: true }).split('\n')).toEqual([
      "Given an array of integers 'nums' and an integer 'target', return indices of the two numbers such that they add up to 'target'.",
      '',
      'You may assume that each input would have exactly one solution, and you may not use the same element twice.',
      '',
      'You can return the answer in any order.',
      '',
      'Example 1:',
      '',
      '    Input: nums = [2,7,11,15], target = 9',
      '    Output: [0,1]',
      '    Explanation: Because nums[0] + nums[1] == 9, we return [0, 1].',
      '',
      'Example 2:',
      '',
      '    Input: nums = [3,2,4], target = 6',
      '    Output: [1,2]',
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
    // Said explicitly, the default is the same as not asking
    expect(htmlToText(twoSumQuestion.content, { keepExamples: false })).toBe(htmlToText(twoSumQuestion.content));
  });

  it.each([
    [
      'an example without a heading',
      '<p>Intro</p><pre><strong>Input:</strong> nums = [1]</pre><p>Middle.</p><p>After.</p>',
      'Intro\n\n    Input: nums = [1]\n\nMiddle.\n\nAfter.',
    ],
    [
      'a picture that belongs to an example',
      '<p><strong class="example">Example 1:</strong></p><p><img src="a.png" alt="x"></p><p>After.</p>',
      'Example 1:\n\n[image: a.png]\n\nAfter.',
    ],
    [
      'every section of examples of a description',
      '<p>Example 1:</p><pre>a = 1</pre><p>In between.</p><p>Example 2:</p><pre>b = 2</pre><p>After.</p>',
      'Example 1:\n\n    a = 1\n\nIn between.\n\nExample 2:\n\n    b = 2\n\nAfter.',
    ],
  ])('keeps %s when asked to', (_, html, kept) => {
    expect(htmlToText(html, { keepExamples: true })).toBe(kept);
  });

  // The one captured description the repo has (problem 175): kept, its examples are code blocks, as its schema tables are
  it('keeps the examples of the captured description of problem 175, and changes nothing else', () => {
    const removed = htmlToText(sqlProblem.data.question.content);
    const text = htmlToText(sqlProblem.data.question.content, { keepExamples: true });

    expect(text).toContain('Example 1:');
    expect(text).toMatch(/^ {4}Input:/m);
    expect(text).toMatch(/^ {4}Output:/m);
    expect(text).toMatch(/^ {4}Explanation:/m);
    // Every line of the description without its examples is still there
    const lines = new Set(text.split('\n'));
    for (const line of removed.split('\n')) {
      expect(lines.has(line), line).toBe(true);
    }
  });

  // Pins what stays as it was: nothing else depends on the option
  it.each([
    ['a code block outside the examples', '<p>Return the answer.</p><pre>a + b\n  c</pre>'],
    ['a list and a table', "<p>Given <code>n</code>.</p><ul><li>'1 <= n <= 9'</li></ul><table><tr><td>a</td><td>b</td></tr></table>"],
    ['a paragraph that only mentions an example', '<p>As in Example 1: the answer is unique.</p>'],
    ['empty input', ''],
  ])('gives a description without examples the same text either way: %s', (_, html) => {
    expect(htmlToText(html, { keepExamples: true })).toBe(htmlToText(html));
  });
});
