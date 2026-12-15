export function dateYear(date) {
  const match = String(date || '').match(/^(?:c\.\s*)?(\d{4})(?:-\d{4})?$/i);
  return match ? Number(match[1]) : null;
}
