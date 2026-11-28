// Removal of the Examples section from a problem description: pure string transforms, no I/O.
// Both run for every problem — `removeExamplesFromHtml` on LeetCode's HTML before it is turned
// into text, `removeExamples` on that text afterwards, in case the first left something behind.

/**
 * Remove Examples section from HTML before converting to text
 */
export function removeExamplesFromHtml(html: string): string {
  // Pattern to match Examples section in HTML
  // Look for patterns like: <p><strong>Example</strong></p> or <p>Example 1:</p>
  const exampleStartPatterns = [
    /<p[^>]*>\s*<strong[^>]*>\s*Example\s*\d*\s*:?\s*<\/strong>\s*<\/p>/gi,
    /<p[^>]*>\s*Example\s*\d*\s*:?\s*<\/p>/gi,
    /<p[^>]*>\s*Examples?\s*:?\s*<\/p>/gi,
    /<strong[^>]*>\s*Example\s*\d*\s*:?\s*<\/strong>/gi
  ];

  let result = html;
  let foundExample = false;

  // Find the start of Examples section
  for (const pattern of exampleStartPatterns) {
    const match = result.match(pattern);
    if (match) {
      foundExample = true;
      // Find the position of the first match
      const matchIndex = result.search(pattern);
      if (matchIndex !== -1) {
        // Find where the Examples section ends (look for Constraints, Follow-up, etc.)
        const afterExample = result.substring(matchIndex);

        // Look for section end markers
        const endPatterns = [
          /<p[^>]*>\s*<strong[^>]*>\s*Constraints?\s*:?\s*<\/strong>\s*<\/p>/i,
          /<p[^>]*>\s*Constraints?\s*:?\s*<\/p>/i,
          /<p[^>]*>\s*<strong[^>]*>\s*Follow-?up\s*:?\s*<\/strong>\s*<\/p>/i,
          /<p[^>]*>\s*Follow-?up\s*:?\s*<\/p>/i,
          /<p[^>]*>\s*<strong[^>]*>\s*Note\s*:?\s*<\/strong>\s*<\/p>/i,
          /<p[^>]*>\s*Note\s*:?\s*<\/p>/i
        ];

        let endIndex = afterExample.length;
        for (const endPattern of endPatterns) {
          const endMatch = afterExample.search(endPattern);
          if (endMatch !== -1 && endMatch < endIndex) {
            endIndex = endMatch;
          }
        }

        // Remove the Examples section
        result = result.substring(0, matchIndex) + result.substring(matchIndex + endIndex);
      }
      break;
    }
  }

  // If we didn't find HTML patterns, try a more aggressive approach
  // Remove everything between "Example" and "Constraints" or similar sections
  if (!foundExample) {
    const aggressivePattern = /(<p[^>]*>.*?Example.*?<\/p>)([\s\S]*?)(?=<p[^>]*>.*?(?:Constraints?|Follow-?up|Note)[\s\S]*?<\/p>)/gi;
    result = result.replace(aggressivePattern, '');
  }

  return result;
}

/**
 * Remove the Examples section from the problem description
 */
export function removeExamples(text: string): string {
  // More aggressive patterns to identify the start of Examples section
  const examplePatterns = [
    /^Example\s*\d*:/im,
    /^Examples?:/im,
    /^Example\s*\d*\s*:/im,
    /^\s*Example\s*\d*:/im,
    /Example\s+1:/i,
    /Example\s+2:/i,
    /Example\s+3:/i
  ];

  const lines = text.split('\n');
  const result: string[] = [];
  let inExamplesSection = false;
  let exampleLineCount = 0;
  const maxExampleLines = 50; // Safety limit to prevent removing too much

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmedLine = line.trim();

    // Check if this line starts the Examples section
    if (!inExamplesSection) {
      const isExampleStart = examplePatterns.some(pattern => pattern.test(trimmedLine));
      if (isExampleStart) {
        inExamplesSection = true;
        exampleLineCount = 0;
        // Skip this line and continue
        continue;
      }
    }

    // If we're in Examples section
    if (inExamplesSection) {
      exampleLineCount++;

      // Safety check: if we've processed too many lines, exit Examples section
      if (exampleLineCount > maxExampleLines) {
        inExamplesSection = false;
        result.push(line);
        continue;
      }

      // Check if we've reached a new section (usually starts with a heading-like pattern)
      const sectionEndPatterns = [
        /^Constraints?:/i,
        /^Follow-?up:/i,
        /^Note:/i,
        /^Follow-?up\s+Question:/i,
        /^Hints?:/i,
        /^Note\s+that:/i,
        /^Note\s+:/i
      ];

      const isSectionEnd = sectionEndPatterns.some(pattern => pattern.test(trimmedLine));
      if (isSectionEnd) {
        inExamplesSection = false;
        // Include this line as it's the start of a new section
        result.push(line);
        continue;
      }

      // Also check for patterns that indicate end of examples (like "Explanation:" followed by constraints)
      // Skip lines that look like example content (Input:, Output:, Explanation: within examples)
      if (/^(Input|Output|Explanation):/i.test(trimmedLine) && exampleLineCount < 20) {
        // This is likely still part of examples, skip it
        continue;
      }

      // Skip lines in Examples section
      continue;
    }

    // Include lines not in Examples section
    result.push(line);
  }

  return result.join('\n');
}
