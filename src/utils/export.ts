export function downloadFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export function exportToCsv<T extends Record<string, unknown>>(
  rows: T[],
  filename: string,
  headers?: { key: keyof T; label: string }[]
): void {
  if (!rows.length) return
  const cols =
    headers ??
    Object.keys(rows[0]).map((k) => ({
      key: k as keyof T,
      label: String(k),
    }))

  const escapeCell = (val: unknown): string => {
    if (val === null || val === undefined) return ''
    const str = String(val)
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`
    }
    return str
  }

  const lines = [
    cols.map((c) => escapeCell(c.label)).join(','),
    ...rows.map((row) => cols.map((c) => escapeCell(row[c.key])).join(',')),
  ]
  downloadFile('\uFEFF' + lines.join('\r\n'), filename.endsWith('.csv') ? filename : `${filename}.csv`, 'text/csv;charset=utf-8;')
}

export function openPrintWindow(title: string, htmlBody: string, pageStyle = ''): void {
  const win = window.open('', '_blank', 'width=900,height=700')
  if (!win) {
    window.print()
    return
  }
  win.document.open()
  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #202B3C;
      margin: 0;
      padding: 16px;
      background: #FFFFFF;
    }
    table { border-collapse: collapse; width: 100%; }
    ${pageStyle}
  </style>
</head>
<body>
  ${htmlBody}
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 180);
    };
  </script>
</body>
</html>`)
  win.document.close()
}
