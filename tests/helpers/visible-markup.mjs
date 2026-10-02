/** Remove complete hidden div subtrees from React SSR output for visible-UI assertions. */
export function visibleMarkup(html) {
  let depth = 0,
    start = 0,
    result = '';
  for (const match of html.matchAll(/<\/?div\b[^>]*>/g)) {
    const closing = match[0].startsWith('</');
    if (depth) {
      depth += closing ? -1 : 1;
      if (!depth) start = match.index + match[0].length;
    } else if (!closing && /\bhidden=""/.test(match[0])) {
      result += html.slice(start, match.index);
      depth = 1;
    }
  }
  return result + html.slice(start);
}
