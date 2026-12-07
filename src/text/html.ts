// LeetCode's problem HTML → plain text for a Python docstring. Pure: no I/O, no `vscode` import.
import { CODE_BLOCK, removeExamples, removeExamplesFromHtml } from './examples';

// A character class of the code points `from` to `to`, built from their numbers: the characters themselves are invisible
// in the source (CLAUDE.md, Gotchas)
const range = (from: number, to: number): string => `${String.fromCharCode(from)}-${String.fromCharCode(to)}`;

// Every control character but tab, LF, CR and NUL, as the characters of a class without its brackets — LF and CR are line breaks, and a NUL
// is the mark of a code block by the time `decodeEntities` runs (`htmlToText` drops every NUL of the HTML first)
const CONTROLS = `${range(0x01, 0x08)}${range(0x0b, 0x0c)}${range(0x0e, 0x1f)}${range(0x7f, 0x9f)}`;

// The control characters, dropped from a description's text
const DROPPED_CONTROLS = new RegExp(`[${CONTROLS}]`, 'g');

// What a browser does not show, so the docstring does not get it: the zero-width space U+200B, and (P2-16) the marks U+200C to
// U+200F (`&zwnj;`, `&zwj;`, `&lrm;`, `&rlm;`) and every control character but tab, LF and NUL (`CONTROLS`)
const INVISIBLE = new RegExp(`[${range(0x200b, 0x200f)}${CONTROLS}]`, 'g');

// The space-like characters a plain space stands for, before the whitespace cleanup: U+00A0 and U+2000 to U+200A (P2-16)
const SPACE_LIKE = new RegExp(`[${String.fromCharCode(0xa0)}${range(0x2000, 0x200a)}]`, 'g');

// The line and paragraph separators U+2028 and U+2029, which end a line (P2-16)
const LINE_SEPARATOR = new RegExp(`[${range(0x2028, 0x2029)}]`, 'g');

// A numeric reference from 128 to 159 as a browser shows it: the character of Windows-1252, as WHATWG's decoder has it. The five
// codes that Windows-1252 leaves out (129, 141, 143, 144 and 157) stay control characters, which are dropped (P2-16)
const WINDOWS_1252 = new Map<number, number>([
  [0x80, 0x20ac], [0x82, 0x201a], [0x83, 0x0192], [0x84, 0x201e], [0x85, 0x2026], [0x86, 0x2020], [0x87, 0x2021],
  [0x88, 0x02c6], [0x89, 0x2030], [0x8a, 0x0160], [0x8b, 0x2039], [0x8c, 0x0152], [0x8e, 0x017d],
  [0x91, 0x2018], [0x92, 0x2019], [0x93, 0x201c], [0x94, 0x201d], [0x95, 0x2022], [0x96, 0x2013], [0x97, 0x2014],
  [0x98, 0x02dc], [0x99, 0x2122], [0x9a, 0x0161], [0x9b, 0x203a], [0x9c, 0x0153], [0x9e, 0x017e], [0x9f, 0x0178],
]);

// While the whitespace of a description is cleaned up, each of its code blocks stands in as `CODE_BLOCK` (defined in
// `./examples`, which reads it there), its number and the mark again; the indentation of a list item, as the mark,
// `I`, its level and the mark again.

// The named entities of HTML 4.01, with `apos`. `le`, `ge` and `ne` are written the way code writes them.
// `lang` and `rang` are U+27E8 and U+27E9: their look-alikes U+2329 and U+232A are easy to type by mistake.
const NAMED_ENTITIES = new Map<string, string>(Object.entries({
  quot: '"', amp: '&', apos: "'", lt: '<', gt: '>', le: '<=', ge: '>=', ne: '!=',
  OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ', fnof: 'ƒ', circ: 'ˆ', tilde: '˜',
  Alpha: 'Α', Beta: 'Β', Gamma: 'Γ', Delta: 'Δ', Epsilon: 'Ε', Zeta: 'Ζ', Eta: 'Η', Theta: 'Θ',
  Iota: 'Ι', Kappa: 'Κ', Lambda: 'Λ', Mu: 'Μ', Nu: 'Ν', Xi: 'Ξ', Omicron: 'Ο', Pi: 'Π',
  Rho: 'Ρ', Sigma: 'Σ', Tau: 'Τ', Upsilon: 'Υ', Phi: 'Φ', Chi: 'Χ', Psi: 'Ψ', Omega: 'Ω',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ',
  iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π',
  rho: 'ρ', sigmaf: 'ς', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ',
  omega: 'ω', thetasym: 'ϑ', upsih: 'ϒ', piv: 'ϖ',
  ensp: String.fromCharCode(0x2002), emsp: String.fromCharCode(0x2003), thinsp: String.fromCharCode(0x2009),
  zwnj: String.fromCharCode(0x200c), zwj: String.fromCharCode(0x200d), lrm: String.fromCharCode(0x200e), rlm: String.fromCharCode(0x200f),
  ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„',
  dagger: '†', Dagger: '‡', bull: '•', hellip: '…', permil: '‰', prime: '′', Prime: '″',
  lsaquo: '‹', rsaquo: '›', oline: '‾', frasl: '⁄', euro: '€',
  image: 'ℑ', weierp: '℘', real: 'ℜ', trade: '™', alefsym: 'ℵ',
  larr: '←', uarr: '↑', rarr: '→', darr: '↓', harr: '↔', crarr: '↵',
  lArr: '⇐', uArr: '⇑', rArr: '⇒', dArr: '⇓', hArr: '⇔',
  forall: '∀', part: '∂', exist: '∃', empty: '∅', nabla: '∇', isin: '∈', notin: '∉', ni: '∋',
  prod: '∏', sum: '∑', minus: '−', lowast: '∗', radic: '√', prop: '∝', infin: '∞', ang: '∠',
  and: '∧', or: '∨', cap: '∩', cup: '∪', int: '∫', there4: '∴', sim: '∼', cong: '≅',
  asymp: '≈', equiv: '≡', sub: '⊂', sup: '⊃', nsub: '⊄', sube: '⊆', supe: '⊇',
  oplus: '⊕', otimes: '⊗', perp: '⊥', sdot: '⋅',
  lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋', lang: '⟨', rang: '⟩',
  loz: '◊', spades: '♠', clubs: '♣', hearts: '♥', diams: '♦',
}));

// Latin-1 has one name per code point from U+00A0 on, in this order. A no-break space is a space in plain text.
const LATIN_1 = ('nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest ' +
  'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig ' +
  'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
).split(' ');
LATIN_1.forEach((name, index) => {
  NAMED_ENTITIES.set(name, name === 'nbsp' ? ' ' : String.fromCharCode(0xa0 + index));
});

// The uppercase names a browser knows of the legacy set, which HTML 4.01 does not have (P2-16)
const UPPERCASE_LEGACY = { AMP: '&', LT: '<', GT: '>', QUOT: '"', COPY: String.fromCharCode(0xa9), REG: String.fromCharCode(0xae) };
for (const [name, character] of Object.entries(UPPERCASE_LEGACY)) {
  NAMED_ENTITIES.set(name, character);
}

// The names a browser decodes without their semicolon too (WHATWG's legacy names): the Latin-1 ones, `amp`, `lt`, `gt` and
// `quot`, and the uppercase ones above (P2-16)
const LEGACY_NAMES = new Set([...LATIN_1, 'amp', 'lt', 'gt', 'quot', ...Object.keys(UPPERCASE_LEGACY)]);
const LONGEST_LEGACY_NAME = Math.max(...[...LEGACY_NAMES].map(name => name.length));

/**
 * `name`, written after `&` with its semicolon or without, as a browser decodes it; `undefined` when it leaves it as written.
 * With its semicolon, a name of the table. Without it, a legacy name: in text one at the start of a longer name as well
 * (`&copy2024` gives the sign and `2024`, `&notin` the not sign and `in`); in an attribute's value only the whole name, and not
 * before `=` (`next`), so that `?a=1&copy=2` stays as written (P2-16).
 */
function decodeName(name: string, semicolon: boolean, inAttribute: boolean, next: string | undefined): string | undefined {
  if (semicolon) {
    return NAMED_ENTITIES.get(name);
  }
  if (inAttribute) {
    return LEGACY_NAMES.has(name) && next !== '=' ? NAMED_ENTITIES.get(name) : undefined;
  }
  for (let length = Math.min(name.length, LONGEST_LEGACY_NAME); length > 0; length--) {
    const prefix = name.slice(0, length);
    if (LEGACY_NAMES.has(prefix)) {
      return `${NAMED_ENTITIES.get(prefix)}${name.slice(length)}`;
    }
  }
  return undefined;
}

/**
 * Decode the HTML entities of `text`: numeric references in decimal or hex, with their semicolon or without it (P2-252: its
 * digits run as far as they go), and the named ones of the table, with their semicolon; a legacy name without it too
 * (`decodeName`; `inAttribute` for the value of an attribute, whose rule is narrower).
 * One pass, so the text an entity decodes to is not decoded again (`&amp;lt;` gives `&lt;`). As in a browser, a number that is
 * no character gives the replacement character, a reference from 128 to 159 the character of Windows-1252, and a name nobody
 * knows stays as written. Then, as P2-16 decided: a line break written as a reference (`&#13;`, `&#10;`) becomes LF like every
 * other line ending, and so do U+2028 and U+2029; a space-like character becomes a plain space; and what a browser does not
 * show — the zero-width space and the marks after it, and the control characters but tab — is dropped, raw or as a reference.
 */
function decodeEntities(text: string, inAttribute = false): string {
  const reference = /&#(\d+);?|&#[xX]([0-9a-fA-F]+);?|&([a-zA-Z][a-zA-Z0-9]*)(;?)/g;
  const decoded = text.replace(reference, (entity, decimal, hex, name, semicolon, offset: number) => {
    if (name) {
      return decodeName(name, semicolon === ';', inAttribute, text[offset + entity.length]) ?? entity;
    }
    const code = parseInt(decimal ?? hex, decimal ? 10 : 16);
    const isCharacter = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
    return isCharacter ? String.fromCodePoint(WINDOWS_1252.get(code) ?? code) : '�';
  });
  return lineBreaksOfPlainText(decoded).replace(SPACE_LIKE, ' ').replace(INVISIBLE, '');
}

/**
 * `text` with the line breaks and the control characters a description has once its entities are decoded — the third group of P2-16's
 * decision: a line ending — a carriage return, alone or before a line feed — and the line and paragraph separators U+2028 and U+2029
 * become a line feed, as every other line ending, and every control character but tab is dropped. A NUL it keeps: by the time it runs,
 * a NUL marks a code block. `decodeEntities` ends with it. In a line comment every text of a problem takes it too, before it is split
 * into lines (`textLines`, `./python.ts`; BACKLOG P2-68): a line comment runs to the end of its line, and a line ending left in a line
 * would end the comment there, the rest of the line as code.
 */
export function lineBreaksOfPlainText(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(LINE_SEPARATOR, '\n').replace(DROPPED_CONTROLS, '');
}

// What is removed inside a code block, in this order: an HTML comment, as the pattern before P2-17 removed it; a doctype and a
// processing instruction (P2-250); and a tag — a name right after `<` (or `</`), then attributes alone — a name, with a value or
// without — and `>` or `/>`. So `<strong>`, `<br/>` and `<span class="x">` are tags, while the comparison `a<b && c>d` is not:
// `&&` is no attribute (P2-17)
const CODE_TAG = new RegExp([
  '<!--[\\s\\S]*?-->',
  // A doctype, and a processing instruction (`<?xml …?>`): its target, a name, right after `<?`, then one line without `<` — so
  // the wildcard of `Map<?, ?>` is kept. The pattern before P2-17 removed both (P2-250)
  '<![dD][oO][cC][tT][yY][pP][eE](?:\\s[^>]*)?>',
  '<\\?[a-zA-Z][^<>\\n]*\\?>',
  // An attribute follows whitespace, or the quote that ends the value before it, as a browser reads `class="a"id="b"` (P2-250)
  `<\\/?[a-zA-Z][a-zA-Z0-9-]*(?:(?:\\s+|(?<=["']))[a-zA-Z_:][-\\w:.]*(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'=<>\x60]+))?)*\\s*\\/?>`,
].join('|'), 'g');

/**
 * A `<pre>` block as plain text: without its tags (`CODE_TAG`), its entities decoded, every line that is not blank indented by four
 * spaces.
 * The other lines are left as they are: the spacing of a code block is part of its content. Blank lines stay,
 * but never more than one in a row.
 */
function codeBlock(code: string): string {
  const lines = decodeEntities(code.replace(CODE_TAG, '')).split('\n');
  while (lines.length > 0 && lines[0].trim() === '') {
    lines.shift();
  }
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  return lines.map(line => (line.trim() === '' ? '' : `    ${line}`)).join('\n').replace(/\n{3,}/g, '\n\n');
}

// A block-level tag other than a paragraph, a list or a table, opening or closing, as a pattern (P2-19)
const BLOCK_TAG = '<\\/?(?:div|blockquote|h[1-6]|hr)(?:\\s[^>]*)?\\/?>';

/** A list that is open at the tag being converted. `next` is the number of the next item of an ordered list. */
interface OpenList {
  ordered: boolean;
  next: number;
}

/**
 * A list tag (`<ul>`, `<ol>`, `<li>` and their closing tags; one written self-closing, `<li/>`, is its opening tag, P2-412) as plain
 * text, given the lists that are open around it.
 * An item always starts a line of its own, whether or not the HTML has a line break there: with a bullet, or with
 * its number in the ordered list it belongs to. An item of a nested list is indented by two spaces per list above
 * it, written as a mark (see `CODE_BLOCK`) because the cleanup of the whitespace in `htmlToText` would strip the
 * spaces. An ordered list counts from 1, or from its `start`. The HTML need not be balanced: a closing tag that
 * closes no list changes nothing, and a list without a closing tag stays open.
 */
function listTag(openLists: OpenList[], closing: boolean, name: string, attributes: string): string {
  const kind = name.toLowerCase();
  if (kind === 'li') {
    if (closing) {
      return '\n';
    }
    const list = openLists[openLists.length - 1];
    const marker = list?.ordered ? `${list.next++}.` : '•';
    return `\n${CODE_BLOCK}I${Math.max(0, openLists.length - 1)}${CODE_BLOCK}${marker} `;
  }
  if (closing) {
    openLists.pop();
  } else {
    const start = parseInt(/\bstart\s*=\s*["']?\s*(-?\d+)/i.exec(attributes)?.[1] ?? '', 10);
    openLists.push({ ordered: kind === 'ol', next: Number.isNaN(start) ? 1 : start });
  }
  return '\n';
}

/**
 * A `<table>` as plain text: one line per row, its cells separated by ` | `. The HTML inside a cell is left for
 * the steps that follow in `htmlToText`. What stands in the table outside of a cell (a caption) gets a line of
 * its own: nothing is dropped. A row ends at its closing tag and a cell at its own, both of which HTML allows
 * to be missing. A line break that the content of a cell produces later (a second paragraph, a list) breaks
 * its row at that point; a cell that holds a code block gets lines of its own.
 */
function table(content: string): string {
  // `text` without its tags and trimmed: empty when it holds nothing else
  const visible = (text: string): string => text.replace(/<[^>]*>/g, '').trim();
  const lines: string[] = [];
  for (const part of content.split(/<tr(?:\s[^>]*)?>/i)) {
    // What stands after a row's closing tag is outside the row
    const [row, ...afterRow] = part.split(/<\/tr>/i);
    const [outside, ...cells] = row
      .split(/<t[dh](?:\s[^>]*)?>/i)
      .map(cell => cell.replace(/<\/t[dh]>/gi, ' ').trim());
    if (visible(outside) !== '') {
      lines.push(outside.trim());
    }
    if (cells.length > 0) {
      lines.push(cells.join(cells.some(cell => cell.includes(CODE_BLOCK)) ? '\n' : ' | '));
    }
    if (visible(afterRow.join('')) !== '') {
      lines.push(afterRow.join(' ').trim());
    }
  }
  return `\n${lines.join('\n')}\n`;
}

/**
 * An `<img>` tag as plain text: a placeholder with the address of the picture, which a docstring cannot show.
 * A space sets it off from the text before and after it, where there is such text. The `alt` text is not shown.
 * An image without an address leaves nothing, as its tag did before.
 */
// `&`, `<` and `>` as references, for text that is decoded later
const ESCAPED: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

function image(tag: string, offset: number, html: string): string {
  // The address is decoded here by the rule of an attribute's value (P2-16), its `&`, `<` and `>` written again as references:
  // the steps that remove tags run before the text is decoded, and the decoding gives them back as they are
  const value = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(tag)?.slice(1).find(value => value !== undefined)?.trim();
  const address = value === undefined ? undefined : decodeEntities(value, true).trim().replace(/[&<>]/g, character => ESCAPED[character]);
  if (!address) {
    return '';
  }
  const isText = (neighbour: string | undefined): boolean => neighbour !== undefined && !/[\s<>]/.test(neighbour);
  return `${isText(html[offset - 1]) ? ' ' : ''}[image: ${address}]${isText(html[offset + tag.length]) ? ' ' : ''}`;
}

/** What `htmlToText` leaves in the text. */
export interface HtmlToTextOptions {
  /** Keep the section of examples of the description. By default it is removed. */
  keepExamples?: boolean;
}

/**
 * Clean HTML content and format as plain readable text for Python docstrings. The section of examples is removed
 * (see `./examples`) unless `keepExamples` is `true`.
 */
export function htmlToText(html: string, { keepExamples = false }: HtmlToTextOptions = {}): string {
  // One line ending, and no NUL: from here on, a NUL is the mark of a code block and nothing else
  html = html.replace(/\r\n?/g, '\n').split(CODE_BLOCK).join('');
  // First, remove Examples section from HTML before converting to text, unless they are kept
  if (!keepExamples) {
    html = removeExamplesFromHtml(html);
  }

  // A code block keeps its own spacing, which the whitespace cleanup at the end would undo: each one is
  // set aside here and put back after that cleanup.
  const codeBlocks: string[] = [];

  // The lists that are open at each list tag (`listTag`)
  const openLists: OpenList[] = [];

  // Convert HTML to clean, readable plain text (no markdown)
  let text = html
    // Every pattern of a tag ends its name, as `(?:\s[^>]*)?` does: `<p[^>]*>` took `<picture>` for `<p>` too (P2-20)
    // Handle code blocks — in any case of the tag (P2-250) — convert to indented text
    .replace(/<pre(?:\s[^>]*)?>([\s\S]*?)<\/pre>/gi, (_, code) => {
      const block = codeBlock(code);
      if (block === '') {
        return '\n';
      }
      codeBlocks.push(block);
      return `\n${CODE_BLOCK}${codeBlocks.length - 1}${CODE_BLOCK}\n`;
    })
    // Handle tables - one row per line, its cells separated by ` | `
    .replace(/<table(?:\s[^>]*)?>([\s\S]*?)<\/table>/gi, (_, content) => table(content))
    // Handle images - keep the address of the picture, which a docstring cannot show. It runs before the step at the end that removes
    // every tag left, which would take an image's address with it (P2-412: until it this blamed the italic passage's pattern, which
    // took `<img …>` for `<i>` until P2-20 ended its name)
    .replace(/<img(?:\s[^>]*)?>/gi, image)
    // Handle inline code - wrap in single quotes to mark as code/parameter. The inline steps from here to the italic ones take
    // their tags in any case (P2-254)
    .replace(/<code(?:\s[^>]*)?>(.*?)<\/code>/gi, "'$1'")
    // Handle superscript (like x^2)
    .replace(/<sup(?:\s[^>]*)?>(.*?)<\/sup>/gi, '^$1')
    // Handle subscript
    .replace(/<sub(?:\s[^>]*)?>(.*?)<\/sub>/gi, '_$1')
    // A paragraph that is the whole content of a list item stays on the line of its marker: no line break between the two
    // (P2-19); so does a division, a block quote or a heading, and a run of them (P2-251), each written self-closing too, which
    // the block-level step below would else end the line at — a paragraph's was removed at the end (P2-254). The `<li>` is taken
    // written self-closing and tight too, `<li/>`, as the list step takes it (P2-412). This step and the paragraph and
    // line-break steps take their tags in any case (P2-251)
    .replace(/(<li(?:\s[^>]*)?\/?>)(?:\s*<(?:p|div|blockquote|h[1-6])(?:\s[^>]*)?\/?>)+/gi, '$1')
    // Paragraphs to newlines
    .replace(/<p(?:\s[^>]*)?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    // The other block-level tags end the line before and after them; a run of them, whitespace alone between, is one line
    // break, as a browser shows `<div>a</div><div>b</div>` on two lines (P2-19)
    .replace(new RegExp(`${BLOCK_TAG}(?:\\s*${BLOCK_TAG})*`, 'gi'), '\n')
    // Bold/strong - just keep the text (no markdown)
    .replace(/<strong(?:\s[^>]*)?>(.*?)<\/strong>/gi, '$1')
    .replace(/<b(?:\s[^>]*)?>(.*?)<\/b>/gi, '$1')
    // Italic/em - just keep the text
    .replace(/<em(?:\s[^>]*)?>(.*?)<\/em>/gi, '$1')
    .replace(/<i(?:\s[^>]*)?>(.*?)<\/i>/gi, '$1')
    // Lists - a bullet or its number per item, a nested list indented. A tag written self-closing and tight, `<li/>`, is the tag its
    // form without the slash is, as a browser opens an element at it; with a space or with attributes before its slash it was taken
    // already (P2-412)
    .replace(/<(\/)?(ul|ol|li)((?:\s[^>]*)?)\/?>/gi, (_, closing, name, attributes) => listTag(openLists, closing !== undefined, name, attributes))
    // Remove remaining HTML tags
    .replace(/<[^>]+>/g, '');

  // Decode HTML entities
  text = decodeEntities(text);

  // Also remove Examples section from text (in case HTML removal missed something), unless they are kept
  if (!keepExamples) {
    text = removeExamples(text);
  }

  // Clean up whitespace
  text = text
    .replace(/[ \t]+/g, ' ')      // Collapse multiple spaces
    .replace(/\n /g, '\n')        // Remove leading spaces after newlines
    .replace(/\n{3,}/g, '\n\n')   // Max 2 consecutive newlines. Runs after the two lines above, so a line
                                  // that holds spaces only is empty by now
    .trim();

  // The indentation of the nested list items, then the code blocks
  text = text.replace(new RegExp(`${CODE_BLOCK}I(\\d+)${CODE_BLOCK}`, 'g'), (_, level) => '  '.repeat(Number(level)));
  return text.replace(new RegExp(`${CODE_BLOCK}(\\d+)${CODE_BLOCK}`, 'g'), (_, index) => codeBlocks[Number(index)]);
}
