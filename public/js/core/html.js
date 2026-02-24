// Client-side HTML utilities.

/**
 * Escape a string for safe HTML output.
 * Prevents XSS when rendering user-provided content.
 *
 * @param {*} s - Value to escape (coerced to string)
 * @returns {string} HTML-safe string
 */
export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
