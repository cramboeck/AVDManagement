/**
 * CSV fuer Excel (Semikolon, UTF-8 mit BOM). Zellen, die mit = + - @ beginnen,
 * bekommen ein fuehrendes Hochkomma, damit Excel sie nicht als Formel
 * ausfuehrt (CSV-Injection ueber Namen aus Kundentenants).
 */

export type CsvCell = string | number | boolean | null | undefined;

export function csvCell(value: CsvCell): string {
  let text = value === null || value === undefined ? '' : typeof value === 'boolean' ? (value ? 'ja' : 'nein') : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers: string[], rows: CsvCell[][]): string {
  return `\ufeff${[headers, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n')}`;
}

export function downloadCsv(fileName: string, headers: string[], rows: CsvCell[][]): void {
  const blob = new Blob([toCsv(headers, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
