// LeetCode's problem HTML → plain text for a Python docstring. Pure: no I/O, no `vscode` import.
import { removeExamples, removeExamplesFromHtml } from './examples';

/**
 * Clean HTML content and format as plain readable text for Python docstrings
 */
export function htmlToText(html: string): string {
  // First, remove Examples section from HTML before converting to text
  html = removeExamplesFromHtml(html);

  // Convert HTML to clean, readable plain text (no markdown)
  let text = html
    // Handle code blocks - convert to indented text
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/g, (_, code) => {
      const cleanCode = code.replace(/<[^>]+>/g, '').trim();
      return '\n    ' + cleanCode.split('\n').join('\n    ') + '\n';
    })
    // Handle inline code - wrap in single quotes to mark as code/parameter
    .replace(/<code[^>]*>(.*?)<\/code>/g, "'$1'")
    // Handle superscript (like x^2)
    .replace(/<sup[^>]*>(.*?)<\/sup>/g, '^$1')
    // Handle subscript
    .replace(/<sub[^>]*>(.*?)<\/sub>/g, '_$1')
    // Paragraphs to newlines
    .replace(/<p[^>]*>/g, '\n')
    .replace(/<\/p>/g, '\n')
    .replace(/<br\s*\/?>/g, '\n')
    // Bold/strong - just keep the text (no markdown)
    .replace(/<strong[^>]*>(.*?)<\/strong>/g, '$1')
    .replace(/<b[^>]*>(.*?)<\/b>/g, '$1')
    // Italic/em - just keep the text
    .replace(/<em[^>]*>(.*?)<\/em>/g, '$1')
    .replace(/<i[^>]*>(.*?)<\/i>/g, '$1')
    // Lists - use simple bullet points
    .replace(/<li[^>]*>/g, '  • ')
    .replace(/<\/li>/g, '\n')
    .replace(/<ul[^>]*>/g, '\n')
    .replace(/<\/ul>/g, '\n')
    .replace(/<ol[^>]*>/g, '\n')
    .replace(/<\/ol>/g, '\n')
    // Remove remaining HTML tags
    .replace(/<[^>]+>/g, '')
    // Decode HTML entities
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&times;/g, '×')
    .replace(/&divide;/g, '÷')
    .replace(/&le;/g, '<=')
    .replace(/&ge;/g, '>=')
    .replace(/&ne;/g, '!=')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code)));

  // Also remove Examples section from text (in case HTML removal missed something)
  text = removeExamples(text);

  // Clean up whitespace
  text = text
    .replace(/\n{3,}/g, '\n\n')  // Max 2 consecutive newlines
    .replace(/[ \t]+/g, ' ')      // Collapse multiple spaces
    .replace(/\n /g, '\n')        // Remove leading spaces after newlines
    .trim();

  return text;
}
