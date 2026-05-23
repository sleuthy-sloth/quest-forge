/**
 * Shared JSON parsing utilities for AI response processing.
 *
 * Used by both client.ts (story/flavor generation) and edu.ts (quiz question
 * generation) to extract JSON payloads from AI model output that may contain
 * thinking prose, markdown fences, or other non-JSON content.
 */

/**
 * Walk through `text` and return the first balanced `{…}` or `[…]` substring
 * that parses as valid JSON.  Returns `null` if none is found.
 *
 * This is deliberately conservative: it walks forward character by character
 * so it doesn't get fooled by a `{` inside prose (e.g. "here {is} my plan").
 *
 * @param text  Raw AI model output to scan.
 * @param type  Which bracket shape to scan for — 'object' for `{…}` only,
 *              'array' for `[…]` only, or 'any' (default) for both.
 */
export function findBalancedJson(
  text: string,
  type: 'object' | 'array' | 'any' = 'any',
): string | null {
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const isObj = ch === '{' && (type === 'object' || type === 'any')
    const isArr = ch === '[' && (type === 'array' || type === 'any')
    if (!isObj && !isArr) continue

    const open = ch
    const close = open === '{' ? '}' : ']'
    let depth = 0
    let j = i
    for (; j < text.length; j++) {
      if (text[j] === open) depth++
      else if (text[j] === close) {
        depth--
        if (depth === 0) break
      }
    }
    if (depth === 0) {
      const candidate = text.slice(i, j + 1)
      try {
        JSON.parse(candidate)
        return candidate
      } catch {
        /* not valid JSON, keep walking */
      }
    }
  }
  return null
}
