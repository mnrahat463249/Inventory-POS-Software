import { formatCurrency } from './currency'
import { formatDateTime, formatExpiryShort } from './date'
import { renderBarcodeToSvgString } from './barcode'
import { openPrintWindow } from './export'
import type {
  AppSettings,
  Customer,
  GoodsReceivedNote,
  Payment,
  Product,
  Purchase,
  Sale,
  SaleItem,
  Supplier,
} from '@/types'

function esc(val?: string | null): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function getLogoHtml(settings?: AppSettings): string {
  if (settings?.store.logoUrl) {
    return `<img src="${settings.store.logoUrl}" alt="Logo" style="height:36px;max-width:120px;object-fit:contain;" />`
  }
  return `<svg width="32" height="32" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M14.2 3.5C14.2 2.4 15.1 1.5 16.2 1.5H19.8C20.9 1.5 21.8 2.4 21.8 3.5V14.2H32.5C33.6 14.2 34.5 15.1 34.5 16.2V19.8C34.5 20.9 33.6 21.8 32.5 21.8H21.8V32.5C21.8 33.6 20.9 34.5 19.8 34.5H16.2C15.1 34.5 14.2 33.6 14.2 32.5V21.8H3.5C2.4 21.8 1.5 20.9 1.5 19.8V16.2C1.5 15.1 2.4 14.2 3.5 14.2H14.2V3.5Z" fill="#328CC6"/>
    <rect x="14.5" y="14.5" width="7" height="7" rx="1.6" fill="#FFFFFF"/>
  </svg>`
}

export function printA4Invoice(sale: Sale, items: SaleItem[], settings?: AppSettings): void {
  const storeName = settings?.store.storeName || 'Demo Pharmacy'
  const address = settings?.store.address || 'Dhaka, Bangladesh'
  const phone = settings?.store.phone || '+880 1711-000100'
  const email = settings?.store.email || 'info@demopharmacy.bd'
  const license = settings?.store.licenseNumber || 'DGDA-DHK-2026-04921'

  const rowsHtml = items
    .map(
      (item, idx) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #E5EAF0;text-align:center;">${idx + 1}</td>
        <td style="padding:8px;border-bottom:1px solid #E5EAF0;">
          <div style="font-weight:600;color:#202B3C;">${esc(item.productName)}</div>
          <div style="font-size:11px;color:#7B8494;">SKU: ${esc(item.sku)} ${item.batchAllocations.length ? `| Batch: ${item.batchAllocations.map((b) => esc(b.batchNumber)).join(', ')}` : ''}</div>
        </td>
        <td style="padding:8px;border-bottom:1px solid #E5EAF0;text-align:center;">${item.quantity} ${esc(item.unit)}</td>
        <td style="padding:8px;border-bottom:1px solid #E5EAF0;text-align:right;">${formatCurrency(item.unitPrice)}</td>
        <td style="padding:8px;border-bottom:1px solid #E5EAF0;text-align:right;font-weight:600;">${formatCurrency(item.lineTotal)}</td>
      </tr>`
    )
    .join('')

  const html = `
    <div style="max-width:780px;margin:0 auto;padding:12px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #328CC6;padding-bottom:14px;margin-bottom:18px;">
        <div style="display:flex;align-items:center;gap:12px;">
          ${getLogoHtml(settings)}
          <div>
            <div style="font-size:20px;font-weight:700;color:#202B3C;">${esc(storeName)}</div>
            <div style="font-size:12px;color:#7B8494;">${esc(address)}</div>
            <div style="font-size:12px;color:#7B8494;">Phone: ${esc(phone)} | Email: ${esc(email)}</div>
            <div style="font-size:11px;color:#7B8494;">Drug License: ${esc(license)}</div>
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:18px;font-weight:700;color:#328CC6;">PHARMACY INVOICE</div>
          <div style="font-size:13px;font-weight:600;margin-top:4px;">${esc(sale.invoiceNumber)}</div>
          <div style="font-size:12px;color:#7B8494;">Date: ${formatDateTime(sale.createdAt)}</div>
          <div style="font-size:12px;color:#7B8494;">Cashier: ${esc(sale.cashierName)}</div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;background:#F8FAFC;border:1px solid #E5EAF0;border-radius:6px;padding:12px;margin-bottom:18px;font-size:12px;">
        <div>
          <div style="font-size:11px;font-weight:700;color:#7B8494;text-transform:uppercase;">Customer / Purchaser</div>
          <div style="font-size:14px;font-weight:600;margin-top:2px;">${esc(sale.customerName)}</div>
          ${sale.customerPhone ? `<div>Phone: ${esc(sale.customerPhone)}</div>` : ''}
          ${sale.patientName ? `<div style="margin-top:4px;"><strong>Patient:</strong> ${esc(sale.patientName)}</div>` : ''}
        </div>
        <div style="text-align:right;">
          ${sale.prescriptionRef ? `<div><strong>Prescription Ref:</strong> ${esc(sale.prescriptionRef)}</div>` : ''}
          ${sale.doctorName ? `<div><strong>Doctor:</strong> ${esc(sale.doctorName)}</div>` : ''}
          <div><strong>Payment Method:</strong> ${esc(sale.paymentMethod.replace('_', ' ').toUpperCase())}</div>
          <div><strong>Status:</strong> ${esc(sale.paymentStatus.toUpperCase())}</div>
        </div>
      </div>

      <table style="font-size:12px;margin-bottom:18px;">
        <thead>
          <tr style="background:#F8FAFC;border-top:1px solid #E5EAF0;border-bottom:1px solid #E5EAF0;">
            <th style="padding:8px;width:40px;text-align:center;">#</th>
            <th style="padding:8px;text-align:left;">Medicine / Item</th>
            <th style="padding:8px;text-align:center;">Qty</th>
            <th style="padding:8px;text-align:right;">Unit Price</th>
            <th style="padding:8px;text-align:right;">Line Total</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div style="display:flex;justify-content:flex-end;">
        <div style="width:280px;font-size:12px;">
          <div style="display:flex;justify-content:space-between;padding:4px 0;"><span>Subtotal</span><span>${formatCurrency(sale.subtotal)}</span></div>
          ${sale.discountAmount > 0 ? `<div style="display:flex;justify-content:space-between;padding:4px 0;color:#299D50;"><span>Discount</span><span>-${formatCurrency(sale.discountAmount)}</span></div>` : ''}
          ${sale.insuranceAmount > 0 ? `<div style="display:flex;justify-content:space-between;padding:4px 0;color:#328CC6;"><span>Insurance (${esc(sale.insuranceProvider || 'Coverage')})</span><span>-${formatCurrency(sale.insuranceAmount)}</span></div>` : ''}
          <div style="display:flex;justify-content:space-between;padding:4px 0;"><span>VAT (${sale.vatRate}%)</span><span>${formatCurrency(sale.vatAmount)}</span></div>
          ${sale.deliveryCharge > 0 ? `<div style="display:flex;justify-content:space-between;padding:4px 0;"><span>Delivery</span><span>${formatCurrency(sale.deliveryCharge)}</span></div>` : ''}
          <div style="display:flex;justify-content:space-between;padding:8px 0;margin-top:4px;border-top:2px solid #202B3C;font-size:15px;font-weight:700;">
            <span>Grand Total</span><span style="color:#328CC6;">${formatCurrency(sale.grandTotal)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;padding:4px 0;"><span>Paid Amount</span><span>${formatCurrency(sale.paidAmount)}</span></div>
          ${sale.dueAmount > 0 ? `<div style="display:flex;justify-content:space-between;padding:4px 0;color:#D94B4B;font-weight:600;"><span>Due Balance</span><span>${formatCurrency(sale.dueAmount)}</span></div>` : ''}
        </div>
      </div>

      <div style="margin-top:34px;border-top:1px dashed #CBD5E1;padding-top:12px;font-size:11px;color:#7B8494;text-align:center;">
        <div>${esc(settings?.pos.receiptFooter || 'Thank you for visiting Demo Pharmacy.')}</div>
        <div style="margin-top:4px;">Software: Demo Pharmacy Management | Currency: BDT (৳)</div>
      </div>
    </div>
  `
  openPrintWindow(`Invoice ${sale.invoiceNumber} — ${storeName}`, html, '@page { size: A4; margin: 12mm; }')
}

export function printThermalReceipt80mm(sale: Sale, items: SaleItem[], settings?: AppSettings): void {
  const storeName = settings?.store.storeName || 'Demo Pharmacy'
  const address = settings?.store.address || 'Dhaka, Bangladesh'
  const phone = settings?.store.phone || '+880 1711-000100'

  const rowsHtml = items
    .map(
      (i) => `
      <tr>
        <td style="padding:4px 0;border-bottom:1px dotted #CBD5E1;">
          <div style="font-weight:600;">${esc(i.productName)}</div>
          <div style="font-size:10px;color:#64748B;">${i.quantity} x ${formatCurrency(i.unitPrice)}</div>
        </td>
        <td style="padding:4px 0;border-bottom:1px dotted #CBD5E1;text-align:right;font-weight:600;vertical-align:top;">
          ${formatCurrency(i.lineTotal)}
        </td>
      </tr>`
    )
    .join('')

  const html = `
    <div style="width:74mm;margin:0 auto;font-size:11px;line-height:1.4;">
      <div style="text-align:center;border-bottom:1px dashed #202B3C;padding-bottom:8px;margin-bottom:8px;">
        ${settings?.pos.showLogoOnReceipt !== false ? `<div style="margin-bottom:4px;">${getLogoHtml(settings)}</div>` : ''}
        <div style="font-size:15px;font-weight:700;">${esc(storeName)}</div>
        <div style="font-size:10px;color:#475569;">${esc(address)}</div>
        <div style="font-size:10px;color:#475569;">Tel: ${esc(phone)}</div>
      </div>
      <div style="margin-bottom:8px;font-size:10px;">
        <div><strong>Inv:</strong> ${esc(sale.invoiceNumber)}</div>
        <div><strong>Date:</strong> ${formatDateTime(sale.createdAt)}</div>
        <div><strong>Customer:</strong> ${esc(sale.customerName)}</div>
        ${sale.patientName ? `<div><strong>Patient:</strong> ${esc(sale.patientName)}</div>` : ''}
        ${sale.prescriptionRef ? `<div><strong>Rx Ref:</strong> ${esc(sale.prescriptionRef)}</div>` : ''}
        ${sale.doctorName ? `<div><strong>Doctor:</strong> ${esc(sale.doctorName)}</div>` : ''}
      </div>
      <table style="font-size:11px;margin-bottom:8px;">
        <thead>
          <tr style="border-top:1px dashed #202B3C;border-bottom:1px dashed #202B3C;">
            <th style="text-align:left;padding:4px 0;">Item</th>
            <th style="text-align:right;padding:4px 0;">Total</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div style="border-top:1px dashed #202B3C;padding-top:6px;font-size:11px;">
        <div style="display:flex;justify-content:space-between;"><span>Subtotal</span><span>${formatCurrency(sale.subtotal)}</span></div>
        ${sale.discountAmount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Discount</span><span>-${formatCurrency(sale.discountAmount)}</span></div>` : ''}
        ${sale.insuranceAmount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Insurance</span><span>-${formatCurrency(sale.insuranceAmount)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;"><span>VAT (${sale.vatRate}%)</span><span>${formatCurrency(sale.vatAmount)}</span></div>
        ${sale.deliveryCharge > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Delivery</span><span>${formatCurrency(sale.deliveryCharge)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-top:4px;padding-top:4px;border-top:1px solid #202B3C;">
          <span>TOTAL</span><span>${formatCurrency(sale.grandTotal)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:4px;"><span>Paid (${esc(sale.paymentMethod.toUpperCase())})</span><span>${formatCurrency(sale.paidAmount)}</span></div>
        ${sale.changeAmount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Change</span><span>${formatCurrency(sale.changeAmount)}</span></div>` : ''}
        ${sale.dueAmount > 0 ? `<div style="display:flex;justify-content:space-between;font-weight:700;"><span>Due</span><span>${formatCurrency(sale.dueAmount)}</span></div>` : ''}
      </div>
      <div style="text-align:center;margin-top:10px;border-top:1px dashed #202B3C;padding-top:6px;font-size:10px;color:#475569;">
        <div>${esc(settings?.pos.receiptHeader || 'Thank you for choosing Demo Pharmacy')}</div>
        <div style="margin-top:2px;">${esc(settings?.pos.receiptFooter || '')}</div>
      </div>
    </div>
  `
  openPrintWindow(`Receipt ${sale.invoiceNumber}`, html, '@page { size: 80mm auto; margin: 2mm; }')
}

export function printProductBarcodes(
  product: Product,
  copies = 6,
  storeName = 'Demo Pharmacy'
): void {
  const svgStr = renderBarcodeToSvgString(product.barcode, {
    width: 1.4,
    height: 36,
    fontSize: 10,
  })

  const labels = Array.from({ length: Math.max(1, Math.min(60, copies)) })
    .map(
      () => `
      <div style="border:1px dashed #CBD5E1;border-radius:4px;padding:8px;text-align:center;page-break-inside:avoid;">
        <div style="font-size:9px;font-weight:700;color:#328CC6;text-transform:uppercase;">${esc(storeName)}</div>
        <div style="font-size:11px;font-weight:700;color:#202B3C;margin:2px 0;">${esc(product.name)}</div>
        <div style="margin:2px auto;display:flex;justify-content:center;">${svgStr}</div>
        <div style="display:flex;justify-content:space-between;font-size:10px;margin-top:2px;">
          <span>${formatExpiryShort(product.expiryDate)}</span>
          <strong>${formatCurrency(product.sellingPrice)} / ${esc(product.unit)}</strong>
        </div>
      </div>`
    )
    .join('')

  const html = `
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;">
      ${labels}
    </div>
  `
  openPrintWindow(`Barcodes — ${product.name}`, html, '@page { size: A4; margin: 10mm; }')
}

export function printCustomerStatement(
  customer: Customer,
  sales: Sale[],
  payments: Payment[],
  settings?: AppSettings
): void {
  const storeName = settings?.store.storeName || 'Demo Pharmacy'
  const rows = sales
    .map(
      (s) => `
      <tr>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;">${formatDateTime(s.createdAt)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;font-weight:600;">${esc(s.invoiceNumber)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;">${esc(s.patientName || 'General Sale')}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;">${formatCurrency(s.grandTotal)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;color:#299D50;">${formatCurrency(s.paidAmount)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;color:#D94B4B;">${formatCurrency(s.dueAmount)}</td>
      </tr>`
    )
    .join('')

  const payRows = payments
    .map(
      (p) => `
      <tr>
        <td style="padding:6px;border-bottom:1px solid #E5EAF0;">${formatDateTime(p.createdAt)}</td>
        <td style="padding:6px;border-bottom:1px solid #E5EAF0;">${esc(p.paymentNumber)}</td>
        <td style="padding:6px;border-bottom:1px solid #E5EAF0;text-transform:uppercase;">${esc(p.method)}</td>
        <td style="padding:6px;border-bottom:1px solid #E5EAF0;text-align:right;font-weight:600;color:#299D50;">${formatCurrency(p.amount)}</td>
      </tr>`
    )
    .join('')

  const html = `
    <div style="max-width:780px;margin:0 auto;padding:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #328CC6;padding-bottom:12px;margin-bottom:16px;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${getLogoHtml(settings)}
          <div>
            <div style="font-size:18px;font-weight:700;">${esc(storeName)}</div>
            <div style="font-size:11px;color:#7B8494;">${esc(settings?.store.address || 'Dhaka, Bangladesh')}</div>
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:16px;font-weight:700;color:#328CC6;">CUSTOMER ACCOUNT STATEMENT</div>
          <div style="font-size:11px;color:#7B8494;">Generated: ${formatDateTime(new Date().toISOString())}</div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;background:#F8FAFC;border:1px solid #E5EAF0;border-radius:6px;padding:12px;margin-bottom:16px;font-size:12px;">
        <div>
          <div style="font-weight:700;font-size:14px;">${esc(customer.name)} (${esc(customer.customerCode)})</div>
          <div>Phone: ${esc(customer.phone)}${customer.altPhone ? ` / ${esc(customer.altPhone)}` : ''}</div>
          ${customer.address ? `<div>Address: ${esc(customer.address)}</div>` : ''}
        </div>
        <div style="text-align:right;">
          <div>Total Orders: <strong>${customer.totalOrders}</strong></div>
          <div>Total Purchases: <strong>${formatCurrency(customer.totalPurchases)}</strong></div>
          <div style="color:#D94B4B;font-size:14px;font-weight:700;margin-top:4px;">Outstanding Due: ${formatCurrency(customer.outstandingBalance)}</div>
        </div>
      </div>

      <h3 style="font-size:13px;margin:12px 0 6px;">Invoice History (${sales.length})</h3>
      <table style="font-size:11px;margin-bottom:18px;">
        <thead>
          <tr style="background:#F8FAFC;border-y:1px solid #E5EAF0;">
            <th style="padding:7px;text-align:left;">Date</th>
            <th style="padding:7px;text-align:left;">Invoice #</th>
            <th style="padding:7px;text-align:left;">Patient</th>
            <th style="padding:7px;text-align:right;">Total</th>
            <th style="padding:7px;text-align:right;">Paid</th>
            <th style="padding:7px;text-align:right;">Due</th>
          </tr>
        </thead>
        <tbody>${rows || '<tr><td colspan="6" style="padding:10px;text-align:center;color:#7B8494;">No invoices recorded.</td></tr>'}</tbody>
      </table>

      <h3 style="font-size:13px;margin:12px 0 6px;">Payment Ledger (${payments.length})</h3>
      <table style="font-size:11px;">
        <thead>
          <tr style="background:#F8FAFC;border-y:1px solid #E5EAF0;">
            <th style="padding:6px;text-align:left;">Date</th>
            <th style="padding:6px;text-align:left;">Payment #</th>
            <th style="padding:6px;text-align:left;">Method</th>
            <th style="padding:6px;text-align:right;">Amount</th>
          </tr>
        </thead>
        <tbody>${payRows || '<tr><td colspan="4" style="padding:10px;text-align:center;color:#7B8494;">No payments recorded.</td></tr>'}</tbody>
      </table>
    </div>
  `
  openPrintWindow(`Statement — ${customer.name}`, html, '@page { size: A4; margin: 12mm; }')
}

export function printGrnVoucher(
  grn: GoodsReceivedNote,
  purchase?: Purchase,
  settings?: AppSettings
): void {
  const storeName = settings?.store.storeName || 'Demo Pharmacy'
  const rows = grn.items
    .map(
      (item, idx) => `
      <tr>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;">${idx + 1}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;">
          <strong>${esc(item.productName)}</strong><br/>
          <span style="font-size:10px;color:#7B8494;">SKU: ${esc(item.sku)}</span>
        </td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;font-family:monospace;">${esc(item.batchNumber)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;">${esc(item.expiryDate)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;">${item.orderedQuantity}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;color:#299D50;font-weight:700;">${item.acceptedQuantity}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;color:#D94B4B;">${item.damagedQuantity}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;">${item.varianceQuantity}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;">${formatCurrency(item.unitCost)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;font-weight:700;">${formatCurrency(item.acceptedCostTotal)}</td>
      </tr>
    `
    )
    .join('')

  const html = `
    <div style="max-width:820px;margin:0 auto;font-family:Inter,Arial,sans-serif;color:#202B3C;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #328CC6;padding-bottom:12px;margin-bottom:16px;">
        <div style="display:flex;align-items:center;gap:12px;">
          ${getLogoHtml(settings)}
          <div>
            <div style="font-size:18px;font-weight:800;">${esc(storeName)}</div>
            <div style="font-size:11px;color:#7B8494;">${esc(settings?.store.address || 'Dhaka, Bangladesh')}</div>
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:16px;font-weight:800;color:#328CC6;">GOODS RECEIVED NOTE (GRN)</div>
          <div style="font-size:13px;font-weight:700;">${esc(grn.grnNumber)}</div>
          <div style="font-size:11px;color:#7B8494;">Received: ${formatDateTime(grn.createdAt)}</div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;background:#F8FAFC;border:1px solid #E5EAF0;border-radius:6px;padding:12px;margin-bottom:16px;font-size:12px;">
        <div>
          <div><strong>Supplier:</strong> ${esc(grn.supplierName)}</div>
          <div><strong>Supplier Invoice:</strong> ${esc(grn.supplierInvoiceNo || purchase?.supplierInvoiceNo || '—')}</div>
          <div><strong>Received Date:</strong> ${esc(grn.receivedDate)}</div>
        </div>
        <div style="text-align:right;">
          <div><strong>Purchase Order #:</strong> ${esc(grn.purchaseNumber)}</div>
          <div><strong>Received By:</strong> ${esc(grn.receivedBy)}</div>
          <div><strong>PO Status:</strong> ${esc((purchase?.status || 'received').toUpperCase())}</div>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:16px;">
        <thead>
          <tr style="background:#F8FAFC;border-y:1px solid #E5EAF0;">
            <th style="padding:7px;text-align:left;">#</th>
            <th style="padding:7px;text-align:left;">Product</th>
            <th style="padding:7px;text-align:left;">Batch</th>
            <th style="padding:7px;text-align:left;">Expiry</th>
            <th style="padding:7px;text-align:right;">Ordered</th>
            <th style="padding:7px;text-align:right;">Accepted</th>
            <th style="padding:7px;text-align:right;">Damaged</th>
            <th style="padding:7px;text-align:right;">Remaining</th>
            <th style="padding:7px;text-align:right;">TP Cost</th>
            <th style="padding:7px;text-align:right;">Accepted Val</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>

      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;font-size:12px;">
        <div style="flex:1;">
          <strong>Receiving Notes:</strong>
          <div style="color:#5A6577;margin-top:4px;">${esc(grn.notes || 'No discrepancies noted.')}</div>
        </div>
        <div style="width:260px;background:#F8FAFC;border:1px solid #E5EAF0;border-radius:6px;padding:10px;">
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
            <span>Total Accepted Units:</span>
            <strong style="color:#299D50;">${grn.totalAcceptedUnits}</strong>
          </div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
            <span>Damaged on Arrival (Quarantined):</span>
            <strong style="color:#D94B4B;">${grn.totalDamagedUnits}</strong>
          </div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
            <span>Damaged Value (Excluded):</span>
            <span>${formatCurrency(grn.totalDamagedCost)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;border-top:1px solid #E5EAF0;padding-top:6px;margin-top:6px;font-size:13px;">
            <strong>Accepted Stock Value:</strong>
            <strong style="color:#328CC6;">${formatCurrency(grn.totalAcceptedCost)}</strong>
          </div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;margin-top:42px;font-size:11px;color:#7B8494;">
        <div style="border-top:1px solid #CBD5E1;padding-top:6px;width:180px;text-align:center;">Received &amp; Verified By</div>
        <div style="border-top:1px solid #CBD5E1;padding-top:6px;width:180px;text-align:center;">Store / Pharmacist Approval</div>
        <div style="border-top:1px solid #CBD5E1;padding-top:6px;width:180px;text-align:center;">Supplier Delivery Representative</div>
      </div>
    </div>
  `
  openPrintWindow(`GRN — ${grn.grnNumber}`, html, '@page { size: A4; margin: 12mm; }')
}

export function printCommercialProfitReport(params: {
  periodLabel: string
  grossSales: number
  itemDiscounts: number
  invoiceDiscounts: number
  returnsSubtotal: number
  netSales: number
  netVatLiability: number
  cogs: number
  grossProfit: number
  operatingExpenses: number
  netOperatingProfit: number
  grossProfitMargin: number
  netProfitMargin: number
  classificationRows: {
    label: string
    netUnitsSold: number
    grossSales: number
    itemDiscounts: number
    invoiceDiscounts: number
    returnsSubtotal: number
    netSales: number
    cogs: number
    grossProfit: number
    grossMarginPct: number
  }[]
  settings?: AppSettings
}): void {
  const storeName = params.settings?.store.storeName || 'Demo Pharmacy'
  const classRowsHtml = params.classificationRows
    .map(
      (r) => `
      <tr>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;font-weight:600;">${esc(r.label)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;">${r.netUnitsSold}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;">${formatCurrency(r.grossSales)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;">${formatCurrency(r.itemDiscounts + r.invoiceDiscounts)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;">${formatCurrency(r.returnsSubtotal)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;font-weight:700;">${formatCurrency(r.netSales)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;">${formatCurrency(r.cogs)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;color:#299D50;font-weight:700;">${formatCurrency(r.grossProfit)}</td>
        <td style="padding:7px;border-bottom:1px solid #E5EAF0;text-align:right;">${r.grossMarginPct.toFixed(2)}%</td>
      </tr>
    `
    )
    .join('')

  const html = `
    <div style="max-width:860px;margin:0 auto;font-family:Inter,Arial,sans-serif;color:#202B3C;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #328CC6;padding-bottom:12px;margin-bottom:16px;">
        <div>
          <div style="font-size:18px;font-weight:800;">${esc(storeName)}</div>
          <div style="font-size:11px;color:#7B8494;">Commercial &amp; Profit Financial Statement (BDT ৳)</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:14px;font-weight:700;color:#328CC6;">Period: ${esc(params.periodLabel)}</div>
          <div style="font-size:11px;color:#7B8494;">Generated: ${formatDateTime(new Date().toISOString())}</div>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:18px;">
        <tbody>
          <tr><td style="padding:6px;border-bottom:1px solid #E5EAF0;">Gross Merchandise Sales</td><td style="padding:6px;border-bottom:1px solid #E5EAF0;text-align:right;font-weight:600;">${formatCurrency(params.grossSales)}</td></tr>
          <tr><td style="padding:6px;border-bottom:1px solid #E5EAF0;">Less: Item-Level Discounts</td><td style="padding:6px;border-bottom:1px solid #E5EAF0;text-align:right;">-${formatCurrency(params.itemDiscounts)}</td></tr>
          <tr><td style="padding:6px;border-bottom:1px solid #E5EAF0;">Less: Invoice-Level Discounts</td><td style="padding:6px;border-bottom:1px solid #E5EAF0;text-align:right;">-${formatCurrency(params.invoiceDiscounts)}</td></tr>
          <tr><td style="padding:6px;border-bottom:1px solid #E5EAF0;">Less: Returns / Refunds (Ex-VAT)</td><td style="padding:6px;border-bottom:1px solid #E5EAF0;text-align:right;">-${formatCurrency(params.returnsSubtotal)}</td></tr>
          <tr style="background:#F8FAFC;"><td style="padding:7px;border-bottom:1px solid #CBD5E1;font-weight:700;">Net Sales Revenue (Ex-VAT)</td><td style="padding:7px;border-bottom:1px solid #CBD5E1;text-align:right;font-weight:800;color:#328CC6;">${formatCurrency(params.netSales)}</td></tr>
          <tr><td style="padding:6px;border-bottom:1px solid #E5EAF0;">Less: Batch-Level COGS (FEFO TP)</td><td style="padding:6px;border-bottom:1px solid #E5EAF0;text-align:right;">-${formatCurrency(params.cogs)}</td></tr>
          <tr style="background:#E9F7EE;"><td style="padding:7px;border-bottom:1px solid #BBE5C8;font-weight:700;">Gross Profit (Margin: ${params.grossProfitMargin.toFixed(2)}%)</td><td style="padding:7px;border-bottom:1px solid #BBE5C8;text-align:right;font-weight:800;color:#299D50;">${formatCurrency(params.grossProfit)}</td></tr>
          <tr><td style="padding:6px;border-bottom:1px solid #E5EAF0;">Less: Operating Expenses</td><td style="padding:6px;border-bottom:1px solid #E5EAF0;text-align:right;">-${formatCurrency(params.operatingExpenses)}</td></tr>
          <tr style="background:#EBF5FB;"><td style="padding:8px;border-bottom:2px solid #328CC6;font-weight:800;">Net Operating Profit (Margin: ${params.netProfitMargin.toFixed(2)}%)</td><td style="padding:8px;border-bottom:2px solid #328CC6;text-align:right;font-weight:800;">${formatCurrency(params.netOperatingProfit)}</td></tr>
          <tr><td style="padding:6px;color:#7B8494;">Memo: Net VAT Liability (Excluded from Profit)</td><td style="padding:6px;text-align:right;font-weight:600;color:#7B8494;">${formatCurrency(params.netVatLiability)}</td></tr>
        </tbody>
      </table>

      <h3 style="font-size:13px;margin:14px 0 8px;">Pharmacy vs Non-Pharmacy Sales &amp; Profit Allocation</h3>
      <table style="width:100%;border-collapse:collapse;font-size:11px;">
        <thead>
          <tr style="background:#F8FAFC;border-y:1px solid #E5EAF0;">
            <th style="padding:7px;text-align:left;">Classification</th>
            <th style="padding:7px;text-align:right;">Net Qty</th>
            <th style="padding:7px;text-align:right;">Gross Sales</th>
            <th style="padding:7px;text-align:right;">Discounts</th>
            <th style="padding:7px;text-align:right;">Returns</th>
            <th style="padding:7px;text-align:right;">Net Sales</th>
            <th style="padding:7px;text-align:right;">COGS</th>
            <th style="padding:7px;text-align:right;">Gross Profit</th>
            <th style="padding:7px;text-align:right;">Margin %</th>
          </tr>
        </thead>
        <tbody>${classRowsHtml}</tbody>
      </table>
    </div>
  `
  openPrintWindow(`Commercial & Profit — ${params.periodLabel}`, html, '@page { size: A4 landscape; margin: 12mm; }')
}

export function printSupplierPaymentReceipt(
  payment: Payment,
  supplier: Supplier | undefined,
  settings?: AppSettings
): void {
  const storeName = settings?.store.storeName || 'Demo Pharmacy'
  const html = `
    <div style="max-width:680px;margin:0 auto;font-family:Inter,Arial,sans-serif;color:#202B3C;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #328CC6;padding-bottom:12px;margin-bottom:16px;">
        <div style="display:flex;align-items:center;gap:12px;">
          ${getLogoHtml(settings)}
          <div>
            <div style="font-size:18px;font-weight:800;">${esc(storeName)}</div>
            <div style="font-size:11px;color:#7B8494;">${esc(settings?.store.address || 'Dhaka, Bangladesh')}</div>
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:15px;font-weight:800;color:#328CC6;">SUPPLIER PAYMENT VOUCHER</div>
          <div style="font-size:13px;font-weight:700;">${esc(payment.paymentNumber)}</div>
          <div style="font-size:11px;color:#7B8494;">${formatDateTime(payment.createdAt)}</div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;background:#F8FAFC;border:1px solid #E5EAF0;border-radius:6px;padding:12px;margin-bottom:16px;font-size:12px;">
        <div>
          <div><strong>Paid To (Supplier):</strong> ${esc(supplier?.name || payment.entityName)}</div>
          <div><strong>Company:</strong> ${esc(supplier?.companyName || '—')}</div>
          <div><strong>Phone:</strong> ${esc(supplier?.phone || '—')}</div>
        </div>
        <div style="text-align:right;">
          <div><strong>Payment Method:</strong> ${esc(payment.method.replace('_', ' ').toUpperCase())}</div>
          <div><strong>Reference / Cheque #:</strong> ${esc(payment.transactionRef || payment.referenceNo || '—')}</div>
          <div><strong>Recorded By:</strong> ${esc(payment.recordedBy)}</div>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:16px;">
        <thead>
          <tr style="background:#F8FAFC;border-y:1px solid #E5EAF0;">
            <th style="padding:8px;text-align:left;">Description</th>
            <th style="padding:8px;text-align:right;">Amount (BDT)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="padding:10px;border-bottom:1px solid #E5EAF0;">${esc(payment.notes || 'Supplier due settlement')}</td>
            <td style="padding:10px;border-bottom:1px solid #E5EAF0;text-align:right;font-weight:800;font-size:15px;color:#299D50;">${formatCurrency(payment.amount)}</td>
          </tr>
        </tbody>
      </table>

      ${
        supplier
          ? `<div style="display:flex;justify-content:flex-end;margin-bottom:18px;">
              <div style="width:260px;background:#F8FAFC;border:1px solid #E5EAF0;border-radius:6px;padding:10px;font-size:12px;">
                <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
                  <span>Remaining Payable Due:</span>
                  <strong style="color:${supplier.outstandingDue > 0 ? '#D94B4B' : '#299D50'};">${formatCurrency(supplier.outstandingDue)}</strong>
                </div>
              </div>
            </div>`
          : ''
      }

      <div style="display:flex;justify-content:space-between;margin-top:44px;font-size:11px;color:#7B8494;">
        <div style="border-top:1px solid #CBD5E1;padding-top:6px;width:180px;text-align:center;">Authorized Signatory</div>
        <div style="border-top:1px solid #CBD5E1;padding-top:6px;width:180px;text-align:center;">Supplier / Receiver Signature</div>
      </div>
    </div>
  `
  openPrintWindow(`Supplier Payment — ${payment.paymentNumber}`, html, '@page { size: A4; margin: 14mm; }')
}
