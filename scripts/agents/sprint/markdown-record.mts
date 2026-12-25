export type TableStyle = 'aligned' | 'compact';

export class MarkdownRecord {
  readonly text: string;
  readonly title: string;
  readonly preamble: string[] = [];
  readonly sections = new Map<string, string[]>();

  constructor(text: string) {
    this.text = text;
    let title = '';
    let current = this.preamble;
    for (const line of text.split('\n')) {
      if (line.startsWith('## ')) {
        current = [];
        this.sections.set(line.slice(3).trim(), current);
      } else if (line.startsWith('# ') && title === '') {
        title = line.slice(2).trim();
      } else {
        current.push(line);
      }
    }
    this.title = title;
  }

  static cells(line: string): string[] {
    return line
      .split(/(?<!\\)\|/)
      .slice(1, -1)
      .map((cell) => cell.trim());
  }

  static tableLines(header: readonly string[], rows: readonly (readonly string[])[], style: TableStyle = 'aligned'): string[] {
    if (style === 'compact') {
      const compact = (cells: readonly string[]) => `| ${header.map((_, column) => String(cells[column] ?? '')).join(' | ')} |`;
      return [compact(header), `| ${header.map(() => '---').join(' | ')} |`, ...rows.map(compact)];
    }
    const widths = header.map((name, column) => Math.max(3, name.length, ...rows.map((cells) => String(cells[column] ?? '').length)));
    const line = (cells: readonly string[]) => `| ${widths.map((width, column) => String(cells[column] ?? '').padEnd(width)).join(' | ')} |`;
    return [line(header), `| ${widths.map((width) => '-'.repeat(width)).join(' | ')} |`, ...rows.map(line)];
  }

  field(name: string): string {
    const prefix = `- ${name}:`;
    const line = this.preamble.find((candidate) => candidate.startsWith(prefix));
    return line ? line.slice(prefix.length).trim() : '';
  }

  lines(heading: string): string[] {
    return (this.sections.get(heading) ?? []).filter((line) => line.trim() !== '');
  }

  bullets(heading: string): string[] {
    return this.lines(heading)
      .filter((line) => line.startsWith('- '))
      .map((line) => line.slice(2).trim());
  }

  table(heading: string): Record<string, string>[] {
    const rows = this.lines(heading)
      .filter((line) => line.startsWith('|'))
      .map(MarkdownRecord.cells);
    if (rows.length < 2) {
      return [];
    }
    const [header, , ...body] = rows;
    return body.map((cells) => Object.fromEntries(header.map((name, column) => [name, cells[column] ?? ''])));
  }

  withSection(heading: string, body: readonly string[]): string {
    const lines = this.text.split('\n');
    const start = lines.indexOf(`## ${heading}`);
    if (start < 0) {
      throw new Error(`There is no "${heading}" section to write`);
    }
    const next = lines.findIndex((line, index) => index > start && line.startsWith('## '));
    return [...lines.slice(0, start + 1), ...(body.length > 0 ? ['', ...body] : []), ...(next < 0 ? [''] : ['', ...lines.slice(next)])].join('\n');
  }
}
