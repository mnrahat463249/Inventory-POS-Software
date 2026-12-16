import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  AlertTriangle,
  Banknote,
  Boxes,
  Calendar,
  Hash,
  Info,
  Package,
  Percent,
  Receipt,
  RotateCcw,
  ShoppingCart,
  Store,
  TrendingUp,
  Truck,
  Users,
} from 'lucide-react'
import { format, startOfMonth, subDays } from 'date-fns'
import { Badge, Button, Card, Input, PageHeader, StatCard } from '@/components/common/ui'
import {
  useBatches,
  useCustomers,
  useExpenses,
  useMasterRecords,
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
  calculateMonthlyFinancialSeries,
  calculatePeriodFinancialMetrics,
  resolveActiveCounters,
  resolveReturnFinancials,
  roundBdt,
} from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'

type DatePreset = 'today' | '7d' | 'month' | '30d' | 'all' | 'custom'

function getPresetRange(preset: Exclude<DatePreset, 'custom'>): { from: string; to: string } {
  const now = new Date()
  const today = format(now, 'yyyy-MM-dd')
  switch (preset) {
    case 'today':
      return { from: today, to: today }
    case '7d':
      return { from: format(subDays(now, 6), 'yyyy-MM-dd'), to: today }
    case 'month':
      return { from: format(startOfMonth(now), 'yyyy-MM-dd'), to: today }
    case '30d':
      return { from: format(subDays(now, 29), 'yyyy-MM-dd'), to: today }
    case 'all':
      return { from: '', to: '' }
  }
}

export function DashboardPage() {
  const navigate = useNavigate()
  const products = useProducts()
  const batches = useBatches()
  const sales = useSales()
  const saleItems = useSaleItems()
  const returns = useReturns()
  const purchases = usePurchases()
  const customers = useCustomers()
  const suppliers = useSuppliers()
  const expenses = useExpenses()
  const settings = useSettings()
  const counterMasters = useMasterRecords('counter')
  const activeCounters = useMemo(() => resolveActiveCounters(counterMasters), [counterMasters])

  const [preset, setPreset] = useState<DatePreset>('month')
  const [dateFrom, setDateFrom] = useState<string>(() => getPresetRange('month').from)
  const [dateTo, setDateTo] = useState<string>(() => getPresetRange('month').to)

  const handleSelectPreset = (nextPreset: Exclude<DatePreset, 'custom'>) => {
    const range = getPresetRange(nextPreset)
    setPreset(nextPreset)
    setDateFrom(range.from)
    setDateTo(range.to)
  }

  const effectiveFrom = dateFrom || undefined
  const effectiveTo = dateTo || undefined
  const expiryAlertDays = settings?.inventory.expiryAlertDays ?? 90

  // Period-scoped financial metrics (no fabricated margins, no range mixing)
  const metrics = useMemo(
    () =>
      calculatePeriodFinancialMetrics({
        sales,
        saleItems,
        returns,
        expenses,
        dateFrom: effectiveFrom,
        dateTo: effectiveTo,
        counters: activeCounters,
      }),
    [sales, saleItems, returns, expenses, effectiveFrom, effectiveTo, activeCounters]
  )

  // Current batch-level inventory valuation & health snapshot
  const inventoryHealth = useMemo(
    () => calculateBatchInventoryValuation(batches, products, expiryAlertDays),
    [batches, products, expiryAlertDays]
  )

  // Last 7 days daily net sales (ex-VAT after returns) vs purchases chart
  const dailyData = useMemo(() => {
    const allSalesById = new Map(sales.map((s) => [s.id, s]))
    return Array.from({ length: 7 }).map((_, idx) => {
      const d = subDays(new Date(), 6 - idx)
      const iso = format(d, 'yyyy-MM-dd')

      const grossDaySales = sales
        .filter((s) => s.status !== 'cancelled' && s.createdAt.slice(0, 10) === iso)
        .reduce((sum, s) => roundBdt(sum + Math.max(0, s.subtotal - s.discountAmount)), 0)

      const dayReturns = returns
        .filter((r) => r.returnType === 'sale_return' && r.createdAt.slice(0, 10) === iso)
        .reduce((sum, r) => roundBdt(sum + resolveReturnFinancials(r, allSalesById).subtotal), 0)

      const dayPurchases = purchases
        .filter((p) => p.purchaseDate.slice(0, 10) === iso)
        .reduce((sum, p) => roundBdt(sum + p.grandTotal), 0)

      return {
        date: format(d, 'dd MMM'),
        sales: roundBdt(grossDaySales - dayReturns),
        purchases: dayPurchases,
      }
    })
  }, [sales, returns, purchases])

  // Real month-by-month sales, gross profit & net profit (last 6 months)
  const monthlySeries = useMemo(
    () =>
      calculateMonthlyFinancialSeries({
        sales,
        saleItems,
        returns,
        expenses,
        monthsCount: 6,
      }),
    [sales, saleItems, returns, expenses]
  )

  // Top Selling Products strictly scoped to selected date range (net units after returns)
  const topProducts = useMemo(() => {
    const periodSaleIds = new Set(
      sales
        .filter((s) => {
          if (s.status === 'cancelled') return false
          const day = s.createdAt.slice(0, 10)
          if (effectiveFrom && day < effectiveFrom) return false
          if (effectiveTo && day > effectiveTo) return false
          return true
        })
        .map((s) => s.id)
    )

    const map = new Map<string, { name: string; qty: number; revenue: number }>()
    for (const item of saleItems) {
      if (!periodSaleIds.has(item.saleId)) continue
      const netQty = Math.max(0, item.quantity - (item.returnedQuantity || 0))
      if (netQty <= 0) continue
      const existing = map.get(item.productId) || { name: item.productName, qty: 0, revenue: 0 }
      const itemDiscPerUnit = item.quantity > 0 ? (item.discountAmount || 0) / item.quantity : 0
      const netLineRev = roundBdt(Math.max(0, netQty * (item.unitPrice - itemDiscPerUnit)))
      existing.qty += netQty
      existing.revenue = roundBdt(existing.revenue + netLineRev)
      map.set(item.productId, existing)
    }
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6)
  }, [sales, saleItems, effectiveFrom, effectiveTo])

  const rangeSummaryLabel =
    preset === 'all' || (!effectiveFrom && !effectiveTo)
      ? 'All Time'
      : `${effectiveFrom || 'Start'} to ${effectiveTo || 'Today'}`

  return (
    <div className="space-y-4">
      <PageHeader
        title="Demo Pharmacy — Executive Dashboard"
        subtitle="Real-time financial metrics, batch-level COGS, stock health, and counter analytics computed from IndexedDB records in BDT (৳)."
        breadcrumbs={[{ label: 'Dashboard' }]}
        actions={
          <Button onClick={() => navigate('/pos')} className="hidden sm:inline-flex">
            <ShoppingCart className="h-3.5 w-3.5" />
            Launch POS Terminal
          </Button>
        }
      />

      {/* Date Range Selector Bar */}
      <Card className="p-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#202B3C] mr-1">
              <Calendar className="h-3.5 w-3.5 text-[#328CC6]" />
              Period:
            </span>
            {(
              [
                ['today', 'Today'],
                ['7d', 'Last 7 Days'],
                ['month', 'This Month'],
                ['30d', 'Last 30 Days'],
                ['all', 'All Time'],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={preset === key ? 'primary' : 'secondary'}
                onClick={() => handleSelectPreset(key)}
              >
                {label}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#7B8494]">From</span>
              <Input
                type="date"
                aria-label="Dashboard date from"
                className="h-8 w-36 text-xs"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value)
                  setPreset('custom')
                }}
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#7B8494]">To</span>
              <Input
                type="date"
                aria-label="Dashboard date to"
                className="h-8 w-36 text-xs"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value)
                  setPreset('custom')
                }}
              />
            </div>
            <Badge variant="primary">{rangeSummaryLabel}</Badge>
          </div>
        </div>
      </Card>

      {/* Period Financial KPIs — Row 1: Revenue, COGS, Profit & Margins */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <StatCard
          label="Net Sales Revenue"
          value={formatCurrency(metrics.netSalesRevenue)}
          subtext={`${metrics.invoicesCount} invoices · Returns ${formatCurrency(metrics.returnSubtotal)}`}
          icon={<Banknote className="h-4 w-4" />}
          tone="primary"
        />
        <StatCard
          label="Net Trade Price Cost"
          value={formatCurrency(metrics.netTradePriceCost)}
          subtext="Batch-level FEFO COGS"
          icon={<Boxes className="h-4 w-4" />}
          tone="neutral"
        />
        <StatCard
          label="Gross Profit"
          value={formatCurrency(metrics.grossProfit)}
          subtext={`Gross Margin: ${metrics.grossProfitMargin.toFixed(2)}%`}
          icon={<TrendingUp className="h-4 w-4" />}
          tone={metrics.grossProfit >= 0 ? 'success' : 'danger'}
        />
        <StatCard
          label="Net Profit"
          value={formatCurrency(metrics.netProfit)}
          subtext={`Expenses: ${formatCurrency(metrics.operatingExpenses)}`}
          icon={<TrendingUp className="h-4 w-4" />}
          tone={metrics.netProfit >= 0 ? 'success' : 'danger'}
        />
        <StatCard
          label="Profit Margins"
          value={`${metrics.grossProfitMargin.toFixed(1)}% / ${metrics.netProfitMargin.toFixed(1)}%`}
          subtext="Gross Margin / Net Margin"
          icon={<Percent className="h-4 w-4" />}
          tone="primary"
        />

        {/* Row 2: Volume & VAT Breakdown */}
        <StatCard
          label="Total Items Traded"
          value={metrics.totalItemsTraded}
          subtext="Distinct SKUs sold (net)"
          icon={<Package className="h-4 w-4" />}
          tone="neutral"
        />
        <StatCard
          label="Total Quantity Sold"
          value={metrics.totalQuantitySold}
          subtext="Net units after returns"
          icon={<Hash className="h-4 w-4" />}
          tone="primary"
        />
        <StatCard
          label="Sales VAT"
          value={formatCurrency(metrics.salesVat)}
          subtext="Collected on period sales"
          icon={<Receipt className="h-4 w-4" />}
          tone="neutral"
        />
        <StatCard
          label="Return VAT"
          value={formatCurrency(metrics.returnVat)}
          subtext={`Net VAT: ${formatCurrency(metrics.netVatPayable)}`}
          icon={<RotateCcw className="h-4 w-4" />}
          tone="warning"
        />
        <StatCard
          label="Operating Expenses"
          value={formatCurrency(metrics.operatingExpenses)}
          subtext="Deducted for Net Profit"
          icon={<Banknote className="h-4 w-4" />}
          tone="danger"
        />
      </div>

      {/* Charts Row: Monthly Sales & Profit + Daily Sales vs Purchases */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-[#202B3C]">
                Monthly Sales &amp; Profit (Last 6 Months, BDT)
              </h3>
              <p className="text-[11px] text-[#7B8494]">
                Computed strictly from each month&apos;s actual sales, returns, batch COGS, and expenses.
              </p>
            </div>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={monthlySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5EAF0" />
                <XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: '#7B8494' }} />
                <YAxis tick={{ fontSize: 11, fill: '#7B8494' }} />
                <Tooltip formatter={(val: number) => formatCurrency(val)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line
                  type="monotone"
                  dataKey="netSales"
                  name="Net Sales (৳)"
                  stroke="#328CC6"
                  strokeWidth={2.5}
                />
                <Line
                  type="monotone"
                  dataKey="grossProfit"
                  name="Gross Profit (৳)"
                  stroke="#299D50"
                  strokeWidth={2.5}
                />
                <Line
                  type="monotone"
                  dataKey="netProfit"
                  name="Net Profit (৳)"
                  stroke="#E6A23C"
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-[#202B3C]">
              Daily Net Sales vs Purchases (Last 7 Days, BDT)
            </h3>
            <p className="text-[11px] text-[#7B8494]">
              Ex-VAT net sales after same-day returns compared against purchase invoices.
            </p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5EAF0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#7B8494' }} />
                <YAxis tick={{ fontSize: 11, fill: '#7B8494' }} />
                <Tooltip formatter={(val: number) => formatCurrency(val)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="sales" name="Net Sales (৳)" fill="#328CC6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="purchases" name="Purchases (৳)" fill="#E6A23C" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Five-Counter Sales Breakdown & Inventory Health Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="p-4 lg:col-span-7">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Store className="h-4 w-4 text-[#328CC6]" />
              <div>
                <h3 className="text-sm font-bold text-[#202B3C]">
                  Five-Counter Sales Breakdown
                </h3>
                <p className="text-[11px] text-[#7B8494]">
                  Period: {rangeSummaryLabel}
                </p>
              </div>
            </div>
            <Badge variant="default">{metrics.invoicesCount} Invoices</Badge>
          </div>

          {metrics.hasUncategorizedCounterSales && (
            <div className="mb-3 flex items-start gap-2 rounded-md border border-[#E5EAF0] bg-[#F8FAFC] px-3 py-2 text-[11px] text-[#475569]">
              <Info className="h-3.5 w-3.5 text-[#328CC6] shrink-0 mt-0.5" />
              <span>
                Historical invoices recorded without a counter tag are shown honestly under{' '}
                <strong>Uncategorized / Historical</strong> rather than estimated across counters.
              </span>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-y border-[#E5EAF0]">
                <tr>
                  <th className="p-2 font-semibold">Counter</th>
                  <th className="p-2 font-semibold text-right">Invoices</th>
                  <th className="p-2 font-semibold text-right">Net Qty</th>
                  <th className="p-2 font-semibold text-right">Net Sales</th>
                  <th className="p-2 font-semibold text-right">Trade Cost</th>
                  <th className="p-2 font-semibold text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {metrics.counterBreakdown.map((row) => (
                  <tr key={row.counterId}>
                    <td className="p-2 font-medium text-[#202B3C]">{row.counterName}</td>
                    <td className="p-2 text-right">{row.invoicesCount}</td>
                    <td className="p-2 text-right">{row.quantitySold}</td>
                    <td className="p-2 text-right font-semibold text-[#328CC6]">
                      {formatCurrency(row.netSalesRevenue)}
                    </td>
                    <td className="p-2 text-right text-[#7B8494]">
                      {formatCurrency(row.tradePriceCost)}
                    </td>
                    <td
                      className={`p-2 text-right font-semibold ${
                        row.grossProfit >= 0 ? 'text-[#299D50]' : 'text-[#D94B4B]'
                      }`}
                    >
                      {formatCurrency(row.grossProfit)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[#F8FAFC] border-t border-[#E5EAF0] font-bold">
                <tr>
                  <td className="p-2 text-[#202B3C]">Total</td>
                  <td className="p-2 text-right">{metrics.invoicesCount}</td>
                  <td className="p-2 text-right">{metrics.totalQuantitySold}</td>
                  <td className="p-2 text-right text-[#328CC6]">
                    {formatCurrency(metrics.netSalesRevenue)}
                  </td>
                  <td className="p-2 text-right">{formatCurrency(metrics.netTradePriceCost)}</td>
                  <td
                    className={`p-2 text-right ${
                      metrics.grossProfit >= 0 ? 'text-[#299D50]' : 'text-[#D94B4B]'
                    }`}
                  >
                    {formatCurrency(metrics.grossProfit)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>

        {/* Inventory Health Summary (Current Batch-Level Snapshot) */}
        <Card className="p-4 lg:col-span-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Boxes className="h-4 w-4 text-[#328CC6]" />
                <div>
                  <h3 className="text-sm font-bold text-[#202B3C]">Inventory Health Summary</h3>
                  <p className="text-[11px] text-[#7B8494]">
                    Current batch-level snapshot (excludes expired &amp; damaged stock)
                  </p>
                </div>
              </div>
              <Badge variant="default">Live</Badge>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-md border border-[#E5EAF0] bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] text-[#7B8494]">Sellable Stock Cost</div>
                <div className="text-sm font-bold text-[#202B3C] mt-0.5">
                  {formatCurrency(inventoryHealth.sellableCostValue)}
                </div>
                <div className="text-[10px] text-[#7B8494] mt-0.5">
                  {inventoryHealth.sellableUnits} sellable units
                </div>
              </div>
              <div className="rounded-md border border-[#E5EAF0] bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] text-[#7B8494]">Sellable Retail Value</div>
                <div className="text-sm font-bold text-[#328CC6] mt-0.5">
                  {formatCurrency(inventoryHealth.sellableRetailValue)}
                </div>
                <div className="text-[10px] text-[#7B8494] mt-0.5">
                  {inventoryHealth.totalActivePhysicalProducts} active products
                </div>
              </div>
              <div className="rounded-md border border-[#FEF6E7] bg-[#FEF6E7]/60 p-2.5">
                <div className="flex items-center justify-between text-[11px] text-[#B87514]">
                  <span>Low Stock Items</span>
                  <AlertTriangle className="h-3.5 w-3.5" />
                </div>
                <div className="text-sm font-bold text-[#B87514] mt-0.5">
                  {inventoryHealth.lowStockProductCount}
                </div>
                <div className="text-[10px] text-[#B87514]/80 mt-0.5">
                  Out of Stock: {inventoryHealth.outOfStockProductCount}
                </div>
              </div>
              <div className="rounded-md border border-[#FDECEC] bg-[#FDECEC]/60 p-2.5">
                <div className="flex items-center justify-between text-[11px] text-[#D94B4B]">
                  <span>Expired Batches</span>
                  <AlertTriangle className="h-3.5 w-3.5" />
                </div>
                <div className="text-sm font-bold text-[#D94B4B] mt-0.5">
                  {inventoryHealth.expiredBatchCount}
                </div>
                <div className="text-[10px] text-[#D94B4B]/80 mt-0.5">
                  Expiring ≤{expiryAlertDays}d: {inventoryHealth.expiringSoonBatchCount}
                </div>
              </div>
            </div>

            <div className="mt-3 space-y-1.5 border-t border-[#E5EAF0] pt-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#7B8494]">Expired Stock Value (Excluded)</span>
                <span className="font-semibold text-[#D94B4B]">
                  {formatCurrency(inventoryHealth.expiredCostValue)} ({inventoryHealth.expiredUnits} u)
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#7B8494]">Damaged Stock Value (Excluded)</span>
                <span className="font-semibold text-[#B87514]">
                  {formatCurrency(inventoryHealth.damagedCostValue)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#7B8494] inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" /> Customers / <Truck className="h-3.5 w-3.5" /> Suppliers
                </span>
                <span className="font-semibold text-[#202B3C]">
                  {customers.length} / {suppliers.length}
                </span>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Top Selling Products (Period-Scoped) */}
      <Card className="p-4">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-bold text-[#202B3C]">
              Top Selling Products (BDT)
            </h3>
            <p className="text-[11px] text-[#7B8494]">
              Net units and ex-VAT revenue after returns for {rangeSummaryLabel}.
            </p>
          </div>
        </div>
        {topProducts.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#7B8494]">
            No net product sales recorded in the selected date range.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-center">
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topProducts} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5EAF0" />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#7B8494' }} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={130}
                    tick={{ fontSize: 11, fill: '#202B3C' }}
                  />
                  <Tooltip formatter={(val: number) => formatCurrency(val)} />
                  <Bar dataKey="revenue" name="Net Revenue (৳)" fill="#328CC6" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] border-y border-[#E5EAF0]">
                  <tr>
                    <th className="p-2 font-semibold">Medicine</th>
                    <th className="p-2 font-semibold text-right">Net Units Sold</th>
                    <th className="p-2 font-semibold text-right">Net Revenue (BDT)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {topProducts.map((tp) => (
                    <tr key={tp.name}>
                      <td className="p-2 font-medium">{tp.name}</td>
                      <td className="p-2 text-right">{tp.qty}</td>
                      <td className="p-2 text-right font-semibold text-[#328CC6]">
                        {formatCurrency(tp.revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
