// Removal of the Examples section from a problem description: pure string transforms, no I/O.
// Both run for every problem whose examples are not kept (`keepExamples`, the setting
// `leetcode.keepExamples`) — `removeExamplesFromHtml` on LeetCode's HTML before it is turned
// into text, `removeExamples` on that text afterwards, in case the first left something behind.

/**
 * While `htmlToText` cleans up the whitespace of a description, each of its code blocks stands in as this mark,
 * its number and the mark again, and the indentation of a list item as the mark, `I`, its level and the mark
 * again: the cleanup would strip the spacing otherwise. It is defined here because `removeExamples` reads a
 * line that holds only a code block as part of an example. Nothing else can produce the mark: a NUL in the
 * description is dropped and `&#0;` decodes to the replacement character.
 */
export const CODE_BLOCK = '\u0000';

/**
 * An example is made of a heading ("Example", "Examples:", "Example 1:" …), of parts with a label ("Input:",
 * "Output:", "Explanation:"), of code blocks, of pictures and, in HTML, of lists and tables. A section of examples
 * begins with its heading and ends at the heading of the section after it: a paragraph or a line that starts with a
 * label such as "Constraints:" or "Follow-up: Can you …", or in HTML a paragraph whose bold text is one ("Constraints").
 * What stands between belongs to the section, an explanation in a list or a paragraph too. When no such heading
 * follows, it ends after the last block that an example is made of, so the removal never cuts on to text that is no
 * example. A paragraph, bold words or an image that only mention an example are no heading: a heading stands alone in
 * its line or block, or starts one. An example without a heading is made of such blocks only: it begins at a block
 * that starts with "Input:".
 */

/** A heading of the examples: alone in a line or a block, or at the start of one (the colon is what tells it from a sentence). */
const HEADING = /^examples?\s*\d*\s*(?::|(?=\s*$))/i;
/** The label of a part of an example at the start of a line or a block. */
const LABEL = /^(?:input|output|explanation)\s*:/i;
/** The label of an input: where an example without a heading starts, and the line `exampleInputs` (`./runnable`) reads. */
export const INPUT = /^input\s*:/i;
/**
 * The heading of a section: up to a few words and a colon at the start of a line or a block ("Constraints:",
 * "Follow up:", "Follow-up: Could you …"). In HTML, a paragraph whose bold text is such words without the colon is
 * one too (`SECTION_NAME`, `<p><strong>Constraints</strong></p>`): bold words alone are no sentence. A label of an
 * example is none: it is read first. A sentence is no label: it has its punctuation.
 */
const WORDS = String.raw`[^\s.,;:!?]{1,40}(?: [^\s.,;:!?]{1,40}){0,4}`;
const SECTION_LABEL = new RegExp(String.raw`^(?!(?:input|output|explanation)\b)${WORDS}\s*:`, 'i');
const SECTION_NAME = new RegExp(String.raw`^(?!(?:input|output|explanation)\b)${WORDS}$`, 'i');
/** A line of text that holds only a code block, or only a picture as `htmlToText` writes one. */
const CODE_LINE = new RegExp(`^${CODE_BLOCK}\\d+${CODE_BLOCK}$`);
const IMAGE_LINE = /^\[image: .*\]$/;

/**
 * What a line or a block is, for the removal: the first seven are what an example is made of (a list and a table
 * only in HTML: in the text they are lines like any other), `section` ends a section of examples.
 */
type Kind = 'heading' | 'input' | 'labelled' | 'code' | 'image' | 'list' | 'table' | 'section';

function lineKind(line: string): Kind | 'blank' | 'other' {
  const trimmed = line.trim();
  if (trimmed === '') {
    return 'blank';
  }
  if (CODE_LINE.test(trimmed)) {
    return 'code';
  }
  if (IMAGE_LINE.test(trimmed)) {
    return 'image';
  }
  if (HEADING.test(trimmed)) {
    return 'heading';
  }
  if (INPUT.test(trimmed)) {
    return 'input';
  }
  if (LABEL.test(trimmed)) {
    return 'labelled';
  }
  return SECTION_LABEL.test(trimmed) ? 'section' : 'other';
}

// A pattern with `g` or `y` keeps a cursor, its `lastIndex`, so each is made where it is read: in `listAt` and `readBlock`, and for
// each walk of `exampleStart` and `exampleEnd` by `startingTags`. Kept at the module's level, each was written through at every use —
// which the suite's reading of a module's top-level state counts where the write names the pattern (BACKLOG P2-383). No pattern at
// the module's level keeps a cursor, here or in `src/text/literal.ts` (P2-395): src/test/unit/text/literal.test.ts holds both to it.
/** The start of the HTML, or the opening tag of the block that a heading in bold stands in. */
const BLOCK_START = /(?:^|<(?:p|div|td|th|li|blockquote|h[1-6])\b[^>]*>)\s*$/i;

/** The text of a block of HTML as a reader sees it: without tags, a no-break space as a space, a run of whitespace as one space. */
function visibleText(block: string): string {
  return block.replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|#x0*a0|#0*160);/gi, ' ').replace(/\s+/g, ' ').trim();
}

/** The text of the first bold element of a block as a reader sees it, or `undefined` when the block has none. */
function boldText(block: string): string | undefined {
  const bold = /<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/i.exec(block)?.[1];
  return bold === undefined ? undefined : visibleText(bold);
}

interface Block {
  kind: Kind | 'empty';
  index: number;
  end: number;
}

/** A list with the lists nested in it: from its first tag to the tag that closes it, or `undefined` when it is not closed. */
function listAt(html: string, index: number): string | undefined {
  const listTags = /<\/?(?:ul|ol)\b[^>]*>/gi;
  listTags.lastIndex = index;
  for (let depth = 0, tag = listTags.exec(html); tag; tag = listTags.exec(html)) {
    depth += tag[0][1] === '/' ? -1 : 1;
    if (depth === 0) {
      return html.slice(index, listTags.lastIndex);
    }
  }
  return undefined;
}

/**
 * The block that stands at `index` of `html` once whitespace is skipped, when a section of examples can begin
 * with it, an example is made of it or it is the heading of a section (`section`, which ends a section of
 * examples); `undefined` for anything else. A heading in bold counts only `inside` a section of examples, or
 * where a block begins (`BLOCK_START`): bold words in the middle of a sentence are no heading. A paragraph
 * without text is `empty`: it can stand between the parts of an example and is not one.
 *
 * Each pattern it tries is made for the one try, sticky and indifferent to the case of a tag: it is tried at the index its `lastIndex`
 * names and nowhere else. A block that is not closed is no block: a cut must not run on to the end of a description over a missing
 * closing tag.
 */
function readBlock(html: string, index: number, inside: boolean): Block | undefined {
  while (index < html.length && /\s/.test(html[index])) {
    index++;
  }
  const at = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = index;
    return pattern.exec(html)?.[0];
  };
  const block = (kind: Block['kind'], text: string): Block => ({ kind, index, end: index + text.length });

  const code = at(/<pre\b[^>]*>[\s\S]*?<\/pre>/iy);
  if (code) {
    return block(INPUT.test(visibleText(code)) ? 'input' : 'code', code);
  }
  const image = at(/<img\b[^>]*>/iy);
  if (image) {
    return block('image', image);
  }
  // An explanation can be made of a list or a table
  const list = /^<(?:ul|ol)\b/i.test(html.slice(index, index + 4)) ? listAt(html, index) : undefined;
  if (list) {
    return block('list', list);
  }
  const table = at(/<table\b[^>]*>[\s\S]*?<\/table>/iy);
  if (table) {
    return block('table', table);
  }
  // A paragraph without its closing tag ends where the next one begins
  const paragraph = at(/<p\b[^>]*>(?:[^<]|<(?!\/?p\b)[^>])*(?:<\/p>|(?=<p\b))/iy);
  if (paragraph) {
    const text = visibleText(paragraph);
    // LeetCode wraps a picture in a paragraph of its own; a paragraph without a picture or text separates blocks
    if (text === '') {
      return block(/<img\b/i.test(paragraph) ? 'image' : 'empty', paragraph);
    }
    if (HEADING.test(text)) {
      return block('heading', paragraph);
    }
    if (INPUT.test(text)) {
      return block('input', paragraph);
    }
    if (LABEL.test(text)) {
      return block('labelled', paragraph);
    }
    return SECTION_LABEL.test(text) || (boldText(paragraph) === text && SECTION_NAME.test(text))
      ? block('section', paragraph)
      : undefined;
  }
  const bold = at(/<(?:strong|b)\b[^>]*>[\s\S]*?<\/(?:strong|b)>/iy);
  if (bold && HEADING.test(visibleText(bold)) && (inside || BLOCK_START.test(html.slice(0, index)))) {
    return block('heading', bold);
  }
  return undefined;
}

/**
 * A tag that begins a block an example is made of, or a heading in bold: everywhere a section of examples can begin. The pattern is made
 * for the walk that reads it, its cursor at `from`.
 */
function startingTags(from: number): RegExp {
  const tags = /<(?:pre|img|p|strong|b)\b[^>]*>/gi;
  tags.lastIndex = from;
  return tags;
}

/** The first block at or after `from` that a section of examples begins with: a heading, or an example without one. */
function exampleStart(html: string, from: number): Block | undefined {
  const startingTag = startingTags(from);
  for (let tag = startingTag.exec(html); tag; tag = startingTag.exec(html)) {
    const block = readBlock(html, tag.index, false);
    if (block?.kind === 'heading' || block?.kind === 'input') {
      return block;
    }
  }
  return undefined;
}

/**
 * Where the section of examples that begins with `first` ends. `end` first follows the blocks that an example is
 * made of. A section that begins with a heading goes on to the heading of the section after it, whatever stands
 * between the two; with no such heading, or for an example without a heading, it ends at `end`. The whitespace
 * after the cut, up to what is kept, is part of the cut.
 */
function exampleEnd(html: string, first: Block): number {
  // The blocks the example is made of, up to the heading of the section after them. An example without a heading
  // ends before the next heading, which begins a section of its own.
  const headed = first.kind === 'heading';
  let last = first.end;
  for (let block = readBlock(html, last, true); block && block.kind !== 'section' && (headed || block.kind !== 'heading');
    block = readBlock(html, block.end, true)) {
    if (block.kind !== 'empty') {
      last = block.end;
    }
  }
  let end = last;
  if (headed) {
    const startingTag = startingTags(last);
    for (let tag = startingTag.exec(html); tag; tag = startingTag.exec(html)) {
      if (/^<p\b/i.test(tag[0]) && readBlock(html, tag.index, true)?.kind === 'section') {
        end = tag.index;
        break;
      }
    }
  }
  while (end < html.length && /\s/.test(html[end])) {
    end++;
  }
  return end;
}

/**
 * Remove the sections of examples from the HTML of a problem description (what a section is: above). Everything
 * else stays as it is.
 */
export function removeExamplesFromHtml(html: string): string {
  let kept = '';
  let cut = 0;
  for (let start = exampleStart(html, 0); start; start = exampleStart(html, cut)) {
    kept += html.slice(cut, start.index);
    cut = exampleEnd(html, start);
  }
  return cut === 0 ? html : kept + html.slice(cut);
}

/**
 * Remove the sections of examples from the text of a problem description, line by line and by the same rules:
 * a code block is a line that holds only `CODE_BLOCK`, a picture a line that holds only `[image: …]`. The
 * blank lines inside a section go with it; one before its heading stays.
 */
export function removeExamples(text: string): string {
  const lines = text.split('\n');
  const kinds = lines.map(lineKind);
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (kinds[i] !== 'heading' && kinds[i] !== 'input') {
      kept.push(lines[i]);
      continue;
    }
    // The lines the example is made of and the blank lines after them, up to the heading of the section after
    // them. An example without a heading ends before the next heading, which begins a section of its own.
    const headed = kinds[i] === 'heading';
    let end = i + 1;
    let last = end;
    for (let j = i + 1; j < lines.length; j++) {
      const kind = kinds[j];
      if (kind === 'other' || kind === 'section' || (kind === 'heading' && !headed)) {
        break;
      }
      end = j + 1;
      if (kind !== 'blank') {
        last = end;
      }
    }
    // A section that begins with a heading goes on to the heading of the section after it, whatever stands between
    if (headed) {
      const section = kinds.indexOf('section', last);
      if (section !== -1) {
        end = section;
      }
    }
    i = end - 1;
  }
  return kept.length === lines.length ? text : kept.join('\n');
}
