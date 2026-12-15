export function searchable(value: string): string {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

export function matchesQuery(title: string, query: string): boolean {
  const needle = searchable(query);
  return needle.length === 0 || searchable(title).includes(needle);
}
