import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Button, Card, Input, PageHeader, StatCard } from '@/components/common/ui'
import {
  useBatches,
  useCustomers,
  useExpenses,
  usePayments,
  useProducts,
  usePurchases,
  useReturns,
  useSaleItems,
  useSales,
  useSettings,
  useSuppliers,
} from '@/hooks/useData'
import {
  calculateBatchInventoryValuation,
  calculatePeriodFinancialMetrics,
  calculateSaleItemNetCogs,
  isProductDeleted,
  toLocalDateKey,
} from '@/utils/calculations'
import { formatCurrency, roundMoney } from '@/utils/currency'
import { formatDate, formatDateTime, isExpiredDate, isExpiringSoonDate } from '@/utils/date'
import { exportToCsv } from '@/utils/export'

type ReportId =
  | 'daily_sales'
  | 'monthly_sales'
  | 'yearly_sales'
  | 'product_sales'
  | 'purchase'
  | 'inventory'
  | 'stock_valuation'
  | 'expiry'
  | 'profit_loss'
  | 'expense'
  | 'customer'
  | 'supplier'
  | 'payment'
  | 'vat'

const REPORT_LIST: { id: ReportId; label: string }[] = [
  { id: 'daily_sales', label: 'Daily Sales' },
  { id: 'monthly_sales', label: 'Monthly Sales' },
  { id: 'yearly_sales', label: 'Yearly Sales' },
  { id: 'product_sales', label: 'Product Sales' },
  { id: 'purchase', label: 'Purchase Report' },
  { id: 'inventory', label: 'Inventory Report' },
  { id: 'stock_valuation', label: 'Stock Valuation' },
  { id: 'expiry', label: 'Expiry Report' },
  { id: 'profit_loss', label: 'Profit & Loss' },
  { id: 'expense', label: 'Expense Report' },
  { id: 'customer', label: 'Customer Report' },
  { id: 'supplier', label: 'Supplier Report' },
  { id: 'payment', label: 'Payment Report' },
  { id: 'vat', label: 'VAT Report' },
]

export function ReportsPage() {
  const sales = useSales()
  const saleItems = useSaleItems()
  const purchases = usePurchases()
  const products = useProducts()
  const batches = useBatches()
  const expenses = useExpenses()
  const customers = useCustomers()
  const suppliers = useSuppliers()
  const payments = usePayments()
  const returns = useReturns()
  const settings = useSettings()

  const [activeReport, setActiveReport] = useState<ReportId>('daily_sales')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const inRange = (isoDate: string) => {
    const d = isoDate.length === 10 ? isoDate : toLocalDateKey(isoDate)
    if (dateFrom && d < dateFrom) return false
    if (dateTo && d > dateTo) return false
    return true
  }

  const filteredSales = useMemo(
    () => sales.filter((s) => s.status !== 'cancelled' && s.status !== 'returned' && inRange(s.createdAt)),
    [sales, dateFrom, dateTo]
  )
  const filteredPurchases = useMemo(
    () => purchases.filter((p) => p.status !== 'draft' && inRange(p.purchaseDate)),
    [purchases, dateFrom, dateTo]
  )
  const filteredExpenses = useMemo(
    () => expenses.filter((e) => inRange(e.expenseDate)),
    [expenses, dateFrom, dateTo]
  )
  const filteredPayments = useMemo(
    () => payments.filter((p) => inRange(p.createdAt)),
    [payments, dateFrom, dateTo]
  )

  const reportData = useMemo(() => {
    const expiryDays = settings?.inventory.expiryAlertDays ?? 90

    switch (activeReport) {
      case 'daily_sales':
      case 'monthly_sales':
      case 'yearly_sales': {
        const sliceLen = activeReport === 'daily_sales' ? 10 : activeReport === 'monthly_sales' ? 7 : 4
        const map = new Map<string, { period: string; invoices: number; subtotal: number; vat: number; total: number; paid: number; due: number }>()
        for (const s of filteredSales) {
          const key = toLocalDateKey(s.createdAt).slice(0, sliceLen)
          const row = map.get(key) || { period: key, invoices: 0, subtotal: 0, vat: 0, total: 0, paid: 0, due: 0 }
          const netSub = roundMoney(Math.max(0, s.subtotal - (s.returnedSubtotal ?? 0)))
          const netVat = roundMoney(Math.max(0, s.vatAmount - (s.returnedVatAmount ?? 0)))
          const netTotal = roundMoney(Math.max(0, s.grandTotal - (s.returnedTotal ?? 0)))
          row.invoices += 1
          row.subtotal = roundMoney(row.subtotal + netSub)
          row.vat = roundMoney(row.vat + netVat)
          row.total = roundMoney(row.total + netTotal)
          row.paid = roundMoney(row.paid + s.paidAmount)
          row.due = roundMoney(row.due + s.dueAmount)
          map.set(key, row)
        }
        const rows = Array.from(map.values()).sort((a, b) => b.period.localeCompare(a.period))
        return {
          columns: ['Period', 'Invoices', 'Subtotal', 'VAT', 'Grand Total', 'Paid', 'Due'],
          rows: rows.map((r) => [
            r.period,
            r.invoices,
            formatCurrency(r.subtotal),
            formatCurrency(r.vat),
            formatCurrency(r.total),
            formatCurrency(r.paid),
            formatCurrency(r.due),
          ]),
          csvRows: rows,
        }
      }

      case 'product_sales': {
        const validSaleIds = new Set(filteredSales.map((s) => s.id))
        const map = new Map<string, { product: string; sku: string; qty: number; revenue: number; cost: number; profit: number }>()
        for (const i of saleItems) {
          if (!validSaleIds.has(i.saleId)) continue
          const qty = Math.max(0, i.quantity - i.returnedQuantity)
          const row = map.get(i.productId) || { product: i.productName, sku: i.sku, qty: 0, revenue: 0, cost: 0, profit: 0 }
          row.qty += qty
          row.revenue = roundMoney(row.revenue + qty * i.unitPrice)
          row.cost = roundMoney(row.cost + calculateSaleItemNetCogs(i))
          row.profit = roundMoney(row.revenue - row.cost)
          map.set(i.productId, row)
        }
        const rows = Array.from(map.values()).sort((a, b) => b.revenue - a.revenue)
        return {
          columns: ['Product', 'SKU', 'Units Sold', 'Revenue (BDT)', 'Cost (BDT)', 'Gross Profit'],
          rows: rows.map((r) => [
            r.product,
            r.sku,
            r.qty,
            formatCurrency(r.revenue),
            formatCurrency(r.cost),
            formatCurrency(r.profit),
          ]),
          csvRows: rows,
        }
      }

      case 'purchase': {
        return {
          columns: ['Purchase #', 'Date', 'Supplier', 'Items', 'Grand Total', 'Paid', 'Due', 'Status'],
          rows: filteredPurchases.map((p) => [
            p.purchaseNumber,
            formatDate(p.purchaseDate),
            p.supplierName,
            p.itemsCount,
            formatCurrency(p.grandTotal),
            formatCurrency(p.paidAmount),
            formatCurrency(p.dueAmount),
            p.stockReceived ? 'Received' : 'Pending',
          ]),
          csvRows: filteredPurchases.map((p) => ({
            PurchaseNo: p.purchaseNumber,
            Date: p.purchaseDate,
            Supplier: p.supplierName,
            TotalBDT: p.grandTotal,
            PaidBDT: p.paidAmount,
            DueBDT: p.dueAmount,
          })),
        }
      }

      case 'inventory': {
        const list = products.filter((p) => !p.isService && !isProductDeleted(p))
        return {
          columns: ['Product', 'SKU', 'Category', 'Stock', 'Min Stock', 'Primary Batch', 'Expiry', 'Status'],
          rows: list.map((p) => [
            p.name,
            p.sku,
            p.categoryName,
            `${p.stock} ${p.unit}`,
            p.minStock,
            p.batchNumber,
            formatDate(p.expiryDate),
            p.stock <= 0 ? 'Out of Stock' : p.stock <= p.minStock ? 'Low Stock' : 'In Stock',
          ]),
          csvRows: list.map((p) => ({
            Product: p.name,
            SKU: p.sku,
            Category: p.categoryName,
            Stock: p.stock,
            MinStock: p.minStock,
            Batch: p.batchNumber,
            Expiry: p.expiryDate,
          })),
        }
      }

      case 'stock_valuation': {
        const list = products.filter((p) => !p.isService && !isProductDeleted(p))
        const activeBatchesByProduct = new Map<string, typeof batches>()
        for (const b of batches) {
          if (b.quantity <= 0 || b.status !== 'active' || isExpiredDate(b.expiryDate)) continue
          const arr = activeBatchesByProduct.get(b.productId) || []
          arr.push(b)
          activeBatchesByProduct.set(b.productId, arr)
        }
        return {
          columns: ['Product', 'Stock', 'Avg Batch Cost', 'Avg Retail / Unit', 'Total Batch Cost (BDT)', 'Retail Value (BDT)', 'Est. Margin'],
          rows: list.map((p) => {
            const pBatches = activeBatchesByProduct.get(p.id) || []
            const qty = pBatches.reduce((sum, b) => sum + b.quantity, 0)
            const c = roundMoney(pBatches.reduce((sum, b) => sum + b.quantity * b.purchasePrice, 0))
            const r = roundMoney(pBatches.reduce((sum, b) => sum + b.quantity * b.sellingPrice, 0))
            const avgCost = qty > 0 ? roundMoney(c / qty) : p.purchasePrice
            const avgRetail = qty > 0 ? roundMoney(r / qty) : p.sellingPrice
            return [
              p.name,
              `${qty} ${p.unit}`,
              formatCurrency(avgCost),
              formatCurrency(avgRetail),
              formatCurrency(c),
              formatCurrency(r),
              formatCurrency(r - c),
            ]
          }),
          csvRows: list.map((p) => {
            const pBatches = activeBatchesByProduct.get(p.id) || []
            const qty = pBatches.reduce((sum, b) => sum + b.quantity, 0)
            return {
              Product: p.name,
              Stock: qty,
              CostValueBDT: roundMoney(pBatches.reduce((sum, b) => sum + b.quantity * b.purchasePrice, 0)),
              RetailValueBDT: roundMoney(pBatches.reduce((sum, b) => sum + b.quantity * b.sellingPrice, 0)),
            }
          }),
        }
      }

      case 'expiry': {
        const list = batches
          .filter((b) => b.quantity > 0)
          .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
        return {
          columns: ['Product', 'Batch #', 'Quantity', 'Expiry Date', 'Batch Value (Cost)', 'Status'],
          rows: list.map((b) => {
            const exp = isExpiredDate(b.expiryDate) || b.status === 'expired'
            const soon = !exp && isExpiringSoonDate(b.expiryDate, expiryDays)
            return [
              b.productName,
              b.batchNumber,
              b.quantity,
              formatDate(b.expiryDate),
              formatCurrency(b.quantity * b.purchasePrice),
              exp ? 'EXPIRED (Blocked)' : soon ? 'Expiring Soon' : 'Valid',
            ]
          }),
          csvRows: list.map((b) => ({
            Product: b.productName,
            Batch: b.batchNumber,
            Qty: b.quantity,
            ExpiryDate: b.expiryDate,
            CostValueBDT: roundMoney(b.quantity * b.purchasePrice),
          })),
        }
      }

      case 'profit_loss': {
        const metrics = calculatePeriodFinancialMetrics({
          sales,
          saleItems,
          returns,
          expenses,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        })
        const batchVal = calculateBatchInventoryValuation(batches, products, expiryDays)
        const rows = [
          { LineItem: 'Gross Merchandise Sales (After Discounts, Ex-VAT)', AmountBDT: metrics.grossSalesBeforeReturns },
          { LineItem: 'Less: Customer Sales Returns (Ex-VAT)', AmountBDT: -metrics.returnSubtotal },
          { LineItem: 'Net Sales Revenue (Ex-VAT)', AmountBDT: metrics.netSalesRevenue },
          { LineItem: 'Less: Batch-Level Cost of Goods Sold (COGS)', AmountBDT: -metrics.netTradePriceCost },
          { LineItem: 'Gross Profit', AmountBDT: metrics.grossProfit },
          { LineItem: 'Less: Operating Expenses', AmountBDT: -metrics.operatingExpenses },
          { LineItem: 'Net Operating Profit / (Loss)', AmountBDT: metrics.netProfit },
          { LineItem: 'Sales VAT Collected', AmountBDT: metrics.salesVat },
          { LineItem: 'Less: Return VAT Refunded', AmountBDT: -metrics.returnVat },
          { LineItem: 'Net VAT Payable', AmountBDT: metrics.netVatPayable },
          { LineItem: 'Active Sellable Inventory Valuation (Batch Cost)', AmountBDT: batchVal.sellableCostValue },
        ]
        return {
          columns: ['Profit & Loss Line Item', 'Amount (BDT ৳)'],
          rows: rows.map((r) => [r.LineItem, formatCurrency(r.AmountBDT)]),
          csvRows: rows,
        }
      }

      case 'expense': {
        return {
          columns: ['Voucher #', 'Date', 'Category', 'Title', 'Method', 'Amount (BDT)'],
          rows: filteredExpenses.map((e) => [
            e.expenseNumber,
            formatDate(e.expenseDate),
            e.categoryName,
            e.title,
            e.paymentMethod.toUpperCase(),
            formatCurrency(e.amount),
          ]),
          csvRows: filteredExpenses.map((e) => ({
            Voucher: e.expenseNumber,
            Date: e.expenseDate,
            Category: e.categoryName,
            Title: e.title,
            AmountBDT: e.amount,
          })),
        }
      }

      case 'customer': {
        return {
          columns: ['Customer', 'Phone', 'Type', 'Orders', 'Total Purchases', 'Outstanding Balance'],
          rows: customers.map((c) => [
            c.name,
            c.phone,
            c.customerType.toUpperCase(),
            c.totalOrders,
            formatCurrency(c.totalPurchases),
            formatCurrency(c.outstandingBalance),
          ]),
          csvRows: customers.map((c) => ({
            Customer: c.name,
            Phone: c.phone,
            Orders: c.totalOrders,
            TotalPurchasesBDT: c.totalPurchases,
            OutstandingBDT: c.outstandingBalance,
          })),
        }
      }

      case 'supplier': {
        return {
          columns: ['Supplier', 'Contact', 'Orders', 'Total Supplied', 'Outstanding Due'],
          rows: suppliers.map((s) => [
            s.name,
            s.phone,
            s.totalOrders,
            formatCurrency(s.totalSupplied),
            formatCurrency(s.outstandingDue),
          ]),
          csvRows: suppliers.map((s) => ({
            Supplier: s.name,
            Phone: s.phone,
            TotalSuppliedBDT: s.totalSupplied,
            OutstandingDueBDT: s.outstandingDue,
          })),
        }
      }

      case 'payment': {
        return {
          columns: ['Payment #', 'Date', 'Party', 'Reference', 'Direction', 'Method', 'Amount (BDT)'],
          rows: filteredPayments.map((p) => [
            p.paymentNumber,
            formatDateTime(p.createdAt),
            p.entityName,
            p.referenceNo || '—',
            p.direction === 'in' ? 'INFLOW' : 'OUTFLOW',
            p.method.toUpperCase(),
            formatCurrency(p.amount),
          ]),
          csvRows: filteredPayments.map((p) => ({
            PaymentNo: p.paymentNumber,
            Date: p.createdAt,
            Party: p.entityName,
            Direction: p.direction,
            Method: p.method,
            AmountBDT: p.amount,
          })),
        }
      }

      case 'vat': {
        return {
          columns: ['Invoice #', 'Date', 'Customer', 'Taxable Subtotal', 'VAT Rate', 'VAT Collected (BDT)', 'Grand Total'],
          rows: filteredSales.map((s) => [
            s.invoiceNumber,
            formatDate(s.createdAt),
            s.customerName,
            formatCurrency(Math.max(0, s.subtotal - s.discountAmount - s.insuranceAmount)),
            `${s.vatRate}%`,
            formatCurrency(s.vatAmount),
            formatCurrency(s.grandTotal),
          ]),
          csvRows: filteredSales.map((s) => ({
            Invoice: s.invoiceNumber,
            Date: s.createdAt.slice(0, 10),
            VatRate: s.vatRate,
            VatAmountBDT: s.vatAmount,
            GrandTotalBDT: s.grandTotal,
          })),
        }
      }
    }
  }, [
    activeReport,
    filteredSales,
    filteredPurchases,
    filteredExpenses,
    filteredPayments,
    saleItems,
    products,
    batches,
    customers,
    suppliers,
    settings?.inventory.expiryAlertDays,
  ])

  const summary = useMemo(() => {
    const rev = filteredSales.reduce((s, x) => s + x.grandTotal, 0)
    const vat = filteredSales.reduce((s, x) => s + x.vatAmount, 0)
    const pur = filteredPurchases.reduce((s, x) => s + x.grandTotal, 0)
    const exp = filteredExpenses.reduce((s, x) => s + x.amount, 0)
    return { rev, vat, pur, exp }
  }, [filteredSales, filteredPurchases, filteredExpenses])

  return (
    <div className="space-y-4">
      <PageHeader
        title="Reports & Financial Analytics"
        subtitle="Comprehensive pharmacy reports with date filters and one-click CSV export in BDT (৳)."
        breadcrumbs={[{ label: 'Finance & System' }, { label: 'Reports' }]}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-36 h-8"
              title="From date"
            />
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-36 h-8"
              title="To date"
            />
            {(dateFrom || dateTo) && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setDateFrom('')
                  setDateTo('')
                }}
              >
                Reset
              </Button>
            )}
            <Button
              onClick={() => {
                if (!reportData.csvRows.length) {
                  toast.warning('No rows to export for the current filter')
                  return
                }
                exportToCsv(
                  reportData.csvRows as Record<string, unknown>[],
                  `demo-pharmacy-${activeReport}-report.csv`
                )
                toast.success('Report exported to CSV')
              }}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Period Sales Revenue" value={formatCurrency(summary.rev)} tone="primary" />
        <StatCard label="Period Purchases" value={formatCurrency(summary.pur)} tone="warning" />
        <StatCard label="Period Expenses" value={formatCurrency(summary.exp)} tone="danger" />
        <StatCard label="Period VAT Collected" value={formatCurrency(summary.vat)} tone="success" />
      </div>

      {/* Report Selector Pills */}
      <div className="flex flex-wrap gap-1.5">
        {REPORT_LIST.map((rep) => (
          <button
            key={rep.id}
            type="button"
            onClick={() => setActiveReport(rep.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
              activeReport === rep.id
                ? 'bg-[#328CC6] text-white'
                : 'bg-white border border-[#E5EAF0] text-[#202B3C] hover:bg-[#F8FAFC]'
            }`}
          >
            {rep.label}
          </button>
        ))}
      </div>

      {/* Report Table */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E5EAF0] flex items-center justify-between">
          <div className="text-sm font-bold text-[#202B3C]">
            {REPORT_LIST.find((r) => r.id === activeReport)?.label} Report
          </div>
          <Badge variant="primary">{reportData.rows.length} row(s)</Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
              <tr>
                {reportData.columns.map((col) => (
                  <th key={col} className="px-3 py-2.5 font-semibold text-[#5A6577] whitespace-nowrap">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {reportData.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={reportData.columns.length}
                    className="px-4 py-10 text-center text-[#7B8494]"
                  >
                    No data available for the selected date range.
                  </td>
                </tr>
              ) : (
                reportData.rows.map((cells, rIdx) => (
                  <tr key={rIdx} className="hover:bg-[#F8FAFC]">
                    {cells.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3 py-2.5 text-[#202B3C]">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
