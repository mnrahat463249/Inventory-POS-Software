import JsBarcode from 'jsbarcode'

export function generateBarcodeValue(prefix = '894'): string {
  // 894 is a clean custom Bangladesh pharmacy EAN-13 style 13-digit numeric code
  let body = prefix
  while (body.length < 12) {
    body += Math.floor(Math.random() * 10).toString()
  }
  const digits = body.slice(0, 12).split('').map(Number)
  let sum = 0
  for (let i = 0; i < 12; i++) {
    sum += digits[i] * (i % 2 === 0 ? 1 : 3)
  }
  const check = (10 - (sum % 10)) % 10
  return `${body.slice(0, 12)}${check}`
}

export function renderBarcodeToSvgString(
  code: string,
  options?: { width?: number; height?: number; fontSize?: number; displayValue?: boolean }
): string {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  try {
    JsBarcode(svg, code || '0000000000000', {
      format: 'CODE128',
      width: options?.width ?? 1.5,
      height: options?.height ?? 42,
      displayValue: options?.displayValue ?? true,
      fontSize: options?.fontSize ?? 11,
      margin: 4,
      background: '#FFFFFF',
      lineColor: '#202B3C',
    })
  } catch {
    svg.innerHTML = `<text x="10" y="20" font-size="12" fill="#202B3C">${code}</text>`
  }
  return new XMLSerializer().serializeToString(svg)
}
