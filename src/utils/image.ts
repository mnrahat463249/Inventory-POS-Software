const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024 // 5 MB

export interface ImageUploadResult {
  dataUrl: string
  width: number
  height: number
  sizeBytes: number
}

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_TYPES.includes(file.type.toLowerCase())) {
    return 'Only JPG, JPEG, PNG, and WebP images are supported.'
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return 'Image size must be 5 MB or less.'
  }
  return null
}

export function processImageFileToDataUrl(
  file: File,
  maxDimension = 640
): Promise<ImageUploadResult> {
  return new Promise((resolve, reject) => {
    const validationError = validateImageFile(file)
    if (validationError) {
      reject(new Error(validationError))
      return
    }

    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Failed to read the selected image file.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Invalid or corrupted image file.'))
      img.onload = () => {
        let { width, height } = img
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height)
          width = Math.round(width * ratio)
          height = Math.round(height * ratio)
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve({
            dataUrl: String(reader.result),
            width: img.width,
            height: img.height,
            sizeBytes: file.size,
          })
          return
        }
        ctx.fillStyle = '#FFFFFF'
        ctx.fillRect(0, 0, width, height)
        ctx.drawImage(img, 0, 0, width, height)
        const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
        const dataUrl = canvas.toDataURL(mime, 0.88)
        resolve({
          dataUrl,
          width,
          height,
          sizeBytes: Math.round((dataUrl.length * 3) / 4),
        })
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

export interface PrescriptionUploadResult {
  dataUrl: string
  fileName: string
  mimeType: string
  sizeBytes: number
}

const PRESCRIPTION_ALLOWED_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]

export function processPrescriptionFile(file: File): Promise<PrescriptionUploadResult> {
  return new Promise((resolve, reject) => {
    const mime = file.type.toLowerCase()
    if (!PRESCRIPTION_ALLOWED_TYPES.includes(mime)) {
      reject(new Error('Supported prescription formats: JPG, JPEG, PNG, WebP, and PDF.'))
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      reject(new Error('Prescription file size must be 8 MB or less.'))
      return
    }

    if (mime === 'application/pdf') {
      const reader = new FileReader()
      reader.onerror = () => reject(new Error('Failed to read PDF file.'))
      reader.onload = () =>
        resolve({
          dataUrl: String(reader.result),
          fileName: file.name,
          mimeType: 'application/pdf',
          sizeBytes: file.size,
        })
      reader.readAsDataURL(file)
      return
    }

    processImageFileToDataUrl(file, 1200)
      .then((res) =>
        resolve({
          dataUrl: res.dataUrl,
          fileName: file.name,
          mimeType: file.type,
          sizeBytes: res.sizeBytes,
        })
      )
      .catch(reject)
  })
}

export type MedicineGraphicKind =
  | 'box-blister'
  | 'box-angled'
  | 'box-wide'
  | 'box-navy'
  | 'service-consult'
  | 'box-blue-yellow'
  | 'box-red'
  | 'tube-yellow'
  | 'box-purple-orange'
  | 'insulin-pen'
  | 'tube-box'
  | 'box-pink'
  | 'bottle-multi'
  | 'box-green'
  | 'sachet-orange'
  | 'box-blue'
  | 'inhaler'
  | 'tube-vitc'
  | 'default-rx'

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`
}

export function createMedicineSvg(
  kind: MedicineGraphicKind,
  label: string,
  sublabel = ''
): string {
  const safeLabel = label.replace(/&/g, '&amp;').replace(/</g, '&lt;').slice(0, 18)
  const safeSub = sublabel.replace(/&/g, '&amp;').replace(/</g, '&lt;').slice(0, 20)

  switch (kind) {
    case 'box-blister':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="24" y="16" width="110" height="62" rx="4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
          <rect x="24" y="16" width="110" height="14" rx="3" fill="#E2E8F0"/>
          <rect x="30" y="36" width="54" height="5" rx="2" fill="#475569"/>
          <rect x="30" y="45" width="76" height="4" rx="2" fill="#94A3B8"/>
          <text x="30" y="64" font-family="Inter,sans-serif" font-size="8" font-weight="700" fill="#334155">${safeLabel}</text>
          <rect x="66" y="64" width="90" height="38" rx="4" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1.5"/>
          <g fill="#FFFFFF" stroke="#94A3B8" stroke-width="1">
            <ellipse cx="82" cy="76" rx="7" ry="4"/>
            <ellipse cx="102" cy="76" rx="7" ry="4"/>
            <ellipse cx="122" cy="76" rx="7" ry="4"/>
            <ellipse cx="142" cy="76" rx="7" ry="4"/>
            <ellipse cx="82" cy="90" rx="7" ry="4"/>
            <ellipse cx="102" cy="90" rx="7" ry="4"/>
            <ellipse cx="122" cy="90" rx="7" ry="4"/>
            <ellipse cx="142" cy="90" rx="7" ry="4"/>
          </g>
        </svg>`)

    case 'box-angled':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <g transform="rotate(-14 90 60)">
            <rect x="34" y="28" width="112" height="64" rx="4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
            <rect x="34" y="28" width="112" height="12" rx="3" fill="#334155"/>
            <circle cx="126" cy="56" r="10" fill="#D94B4B"/>
            <text x="44" y="56" font-family="Inter,sans-serif" font-size="9" font-weight="700" fill="#1E293B">${safeLabel}</text>
            <text x="44" y="68" font-family="Inter,sans-serif" font-size="7" fill="#64748B">${safeSub}</text>
            <rect x="44" y="76" width="46" height="4" rx="2" fill="#328CC6"/>
          </g>
        </svg>`)

    case 'box-wide':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="20" y="34" width="140" height="52" rx="4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
          <rect x="20" y="34" width="44" height="52" rx="4" fill="#A855F7"/>
          <rect x="58" y="34" width="6" height="52" fill="#A855F7"/>
          <text x="72" y="55" font-family="Inter,sans-serif" font-size="9" font-weight="700" fill="#1E293B">${safeLabel}</text>
          <text x="72" y="67" font-family="Inter,sans-serif" font-size="7" fill="#64748B">${safeSub}</text>
          <rect x="72" y="74" width="48" height="4" rx="2" fill="#CBD5E1"/>
        </svg>`)

    case 'box-navy':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="24" y="24" width="132" height="72" rx="4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
          <path d="M24 68 Q75 56 156 76 L156 96 L24 96 Z" fill="#1E3A8A"/>
          <text x="34" y="45" font-family="Inter,sans-serif" font-size="9" font-weight="700" fill="#1E3A8A">${safeLabel}</text>
          <text x="34" y="57" font-family="Inter,sans-serif" font-size="7" fill="#64748B">${safeSub}</text>
          <circle cx="136" cy="45" r="7" fill="#DBEAFE"/>
        </svg>`)

    case 'service-consult':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <defs>
            <linearGradient id="sg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#1D72D8"/>
              <stop offset="100%" stop-color="#0E346A"/>
            </linearGradient>
          </defs>
          <rect width="180" height="120" rx="6" fill="url(#sg)"/>
          <circle cx="72" cy="48" r="10" fill="#FFFFFF" opacity="0.95"/>
          <path d="M56 76 C56 64 88 64 88 76" fill="#FFFFFF" opacity="0.95"/>
          <circle cx="108" cy="48" r="10" fill="#93C5FD"/>
          <path d="M92 76 C92 64 124 64 124 76" fill="#93C5FD"/>
          <rect x="82" y="22" width="16" height="14" rx="4" fill="#FFFFFF"/>
          <text x="90" y="32" text-anchor="middle" font-family="Inter,sans-serif" font-size="9" font-weight="700" fill="#1D72D8">+</text>
          <text x="90" y="96" text-anchor="middle" font-family="Inter,sans-serif" font-size="9.5" font-weight="700" fill="#FFFFFF">Pharmacist</text>
          <text x="90" y="108" text-anchor="middle" font-family="Inter,sans-serif" font-size="8" fill="#BFDBFE">Consultation</text>
        </svg>`)

    case 'box-blue-yellow':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="26" y="22" width="128" height="76" rx="4" fill="#FACC15" stroke="#CA8A04" stroke-width="1.2"/>
          <rect x="26" y="22" width="24" height="76" rx="3" fill="#1D4ED8"/>
          <rect x="50" y="22" width="104" height="76" fill="#1E40AF"/>
          <polygon points="50,22 154,22 154,48 50,28" fill="#FACC15"/>
          <text x="60" y="64" font-family="Inter,sans-serif" font-size="9" font-weight="700" fill="#FFFFFF">${safeLabel}</text>
          <text x="60" y="76" font-family="Inter,sans-serif" font-size="7" fill="#DBEAFE">${safeSub}</text>
          <circle cx="136" cy="34" r="9" fill="#1D4ED8"/>
          <text x="136" y="37" text-anchor="middle" font-family="Inter,sans-serif" font-size="7" font-weight="700" fill="#FACC15">50</text>
        </svg>`)

    case 'box-red':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="34" y="16" width="112" height="88" rx="4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
          <rect x="34" y="16" width="112" height="36" rx="3" fill="#C81E1E"/>
          <text x="90" y="39" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="#FFFFFF">${safeLabel}</text>
          <text x="90" y="68" text-anchor="middle" font-family="Inter,sans-serif" font-size="8" font-weight="600" fill="#334155">${safeSub}</text>
          <rect x="58" y="80" width="64" height="6" rx="3" fill="#FEE2E2"/>
        </svg>`)

    case 'tube-yellow':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <g transform="rotate(-7 90 60)">
            <rect x="22" y="36" width="136" height="48" rx="4" fill="#FDE047" stroke="#CBD5E1" stroke-width="1.2"/>
            <rect x="116" y="36" width="42" height="48" rx="3" fill="#FFFFFF"/>
            <text x="32" y="57" font-family="Inter,sans-serif" font-size="8.5" font-weight="700" fill="#1E293B">${safeLabel}</text>
            <text x="32" y="69" font-family="Inter,sans-serif" font-size="7" fill="#475569">${safeSub}</text>
            <rect x="124" y="54" width="26" height="12" rx="2" fill="#FEF08A"/>
          </g>
        </svg>`)

    case 'box-purple-orange':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="26" y="20" width="128" height="80" rx="5" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
          <rect x="26" y="20" width="128" height="28" rx="4" fill="#3730A3"/>
          <rect x="92" y="48" width="62" height="24" fill="#F97316"/>
          <text x="36" y="38" font-family="Inter,sans-serif" font-size="9.5" font-weight="700" fill="#FFFFFF">${safeLabel}</text>
          <text x="123" y="64" text-anchor="middle" font-family="Inter,sans-serif" font-size="8.5" font-weight="700" fill="#FFFFFF">400mg</text>
          <text x="36" y="84" font-family="Inter,sans-serif" font-size="7.5" fill="#475569">${safeSub}</text>
        </svg>`)

    case 'insulin-pen':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="22" y="20" width="16" height="80" rx="6" fill="#E2E8F0" stroke="#94A3B8" stroke-width="1.2"/>
          <rect x="25" y="24" width="10" height="26" rx="3" fill="#7C3AED"/>
          <rect x="52" y="20" width="106" height="80" rx="4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
          <rect x="52" y="20" width="106" height="28" rx="3" fill="#6D28D9"/>
          <rect x="116" y="48" width="42" height="52" fill="#328CC6" opacity="0.16"/>
          <text x="62" y="38" font-family="Inter,sans-serif" font-size="8.5" font-weight="700" fill="#FFFFFF">${safeLabel}</text>
          <text x="62" y="68" font-family="Inter,sans-serif" font-size="8" font-weight="600" fill="#334155">100 IU/ml</text>
          <text x="62" y="82" font-family="Inter,sans-serif" font-size="7" fill="#64748B">${safeSub}</text>
        </svg>`)

    case 'tube-box':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <g transform="rotate(-12 90 60)">
            <rect x="22" y="40" width="132" height="40" rx="4" fill="#FACC15" stroke="#CBD5E1" stroke-width="1.2"/>
            <rect x="22" y="40" width="94" height="40" rx="4" fill="#FFFFFF"/>
            <rect x="22" y="40" width="94" height="10" fill="#328CC6"/>
            <text x="30" y="63" font-family="Inter,sans-serif" font-size="8.5" font-weight="700" fill="#1E293B">${safeLabel}</text>
            <text x="30" y="73" font-family="Inter,sans-serif" font-size="7" fill="#64748B">${safeSub}</text>
          </g>
        </svg>`)

    case 'box-pink':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="24" y="20" width="132" height="80" rx="5" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
          <path d="M24 20 H156 V66 Q90 80 24 62 Z" fill="#EC4899"/>
          <text x="36" y="45" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="#FFFFFF">${safeLabel}</text>
          <rect x="108" y="34" width="38" height="16" rx="8" fill="#FBCFE8"/>
          <text x="127" y="45" text-anchor="middle" font-family="Inter,sans-serif" font-size="7.5" font-weight="700" fill="#9D174D">500mg</text>
          <text x="36" y="86" font-family="Inter,sans-serif" font-size="7.5" fill="#475569">${safeSub}</text>
        </svg>`)

    case 'bottle-multi':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="64" y="12" width="52" height="14" rx="3" fill="#475569"/>
          <rect x="52" y="26" width="76" height="82" rx="10" fill="#92400E"/>
          <rect x="52" y="42" width="76" height="52" fill="#1E3A5F"/>
          <text x="90" y="61" text-anchor="middle" font-family="Inter,sans-serif" font-size="8.5" font-weight="700" fill="#FFFFFF">MULTIVITAMIN</text>
          <text x="90" y="74" text-anchor="middle" font-family="Inter,sans-serif" font-size="7" fill="#93C5FD">Daily Formula</text>
          <circle cx="68" cy="85" r="5" fill="#F97316"/>
          <circle cx="90" cy="85" r="5" fill="#22C55E"/>
          <circle cx="112" cy="85" r="5" fill="#EAB308"/>
        </svg>`)

    case 'box-green':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="38" y="16" width="104" height="88" rx="4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
          <rect x="38" y="16" width="104" height="18" rx="3" fill="#16A34A"/>
          <circle cx="118" cy="64" r="14" fill="#DCFCE7"/>
          <text x="48" y="54" font-family="Inter,sans-serif" font-size="9" font-weight="700" fill="#1E293B">${safeLabel}</text>
          <text x="48" y="68" font-family="Inter,sans-serif" font-size="7.5" fill="#64748B">${safeSub}</text>
          <rect x="48" y="82" width="44" height="5" rx="2" fill="#86EFAC"/>
        </svg>`)

    case 'sachet-orange':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="44" y="16" width="92" height="88" rx="6" fill="#F59E0B" stroke="#D97706" stroke-width="1.5"/>
          <rect x="44" y="16" width="92" height="10" rx="3" fill="#FDE68A"/>
          <rect x="44" y="94" width="92" height="10" rx="3" fill="#FDE68A"/>
          <text x="90" y="54" text-anchor="middle" font-family="Inter,sans-serif" font-size="14" font-weight="800" fill="#FFFFFF">O.R.S.</text>
          <text x="90" y="68" text-anchor="middle" font-family="Inter,sans-serif" font-size="7.5" font-weight="600" fill="#FEF3C7">Orange Rehydration</text>
          <circle cx="76" cy="82" r="7" fill="#EA580C"/>
          <circle cx="96" cy="82" r="6" fill="#FB923C"/>
        </svg>`)

    case 'box-blue':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="26" y="20" width="128" height="80" rx="5" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
          <rect x="26" y="20" width="128" height="22" rx="4" fill="#2563EB"/>
          <rect x="26" y="82" width="128" height="18" rx="4" fill="#328CC6"/>
          <text x="90" y="58" text-anchor="middle" font-family="Inter,sans-serif" font-size="10.5" font-weight="700" fill="#1E3A8A">${safeLabel}</text>
          <text x="90" y="72" text-anchor="middle" font-family="Inter,sans-serif" font-size="7.5" fill="#64748B">${safeSub}</text>
        </svg>`)

    case 'inhaler':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <path d="M56 26 H78 V74 L94 74 V94 H56 Z" fill="#38BDF8" stroke="#0284C7" stroke-width="1.5"/>
          <rect x="60" y="18" width="14" height="12" rx="2" fill="#CBD5E1"/>
          <rect x="102" y="26" width="44" height="68" rx="4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
          <rect x="102" y="26" width="44" height="16" rx="3" fill="#0284C7"/>
          <text x="124" y="60" text-anchor="middle" font-family="Inter,sans-serif" font-size="7.5" font-weight="700" fill="#1E293B">Inhaler</text>
          <text x="124" y="72" text-anchor="middle" font-family="Inter,sans-serif" font-size="6.5" fill="#64748B">100 mcg</text>
        </svg>`)

    case 'tube-vitc':
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="74" y="12" width="32" height="12" rx="3" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.2"/>
          <rect x="70" y="24" width="40" height="84" rx="6" fill="#F97316"/>
          <rect x="70" y="42" width="40" height="44" fill="#FB923C"/>
          <circle cx="90" cy="56" r="10" fill="#FFFFFF"/>
          <text x="90" y="60" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="800" fill="#EA580C">C</text>
          <text x="90" y="80" text-anchor="middle" font-family="Inter,sans-serif" font-size="7" font-weight="700" fill="#FFFFFF">1000mg</text>
        </svg>`)

    default:
      return svgToDataUrl(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120">
          <rect width="180" height="120" fill="#FFFFFF"/>
          <rect x="34" y="22" width="112" height="76" rx="5" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
          <rect x="34" y="22" width="112" height="18" rx="4" fill="#328CC6"/>
          <text x="90" y="60" text-anchor="middle" font-family="Inter,sans-serif" font-size="9" font-weight="700" fill="#202B3C">${safeLabel}</text>
          <text x="90" y="74" text-anchor="middle" font-family="Inter,sans-serif" font-size="7.5" fill="#7B8494">${safeSub}</text>
        </svg>`)
  }
}
