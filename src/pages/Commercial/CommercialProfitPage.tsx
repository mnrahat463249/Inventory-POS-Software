import { useMemo, useState } from 'react'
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
  Calendar,
  Download,
  Percent,
  Printer,
  Receipt,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { format, startOfMonth, startOfWeek, subDays } from 'date-fns'
import { toast } from 'sonner'
import { Badge, Button, Card, Input, PageHeader, Select, StatCard } from '@/components/common/ui'
import {
  useBatches,
  useCategories,
  useExpenses,
  useProducts,
  useReturns,
  useSaleItems,
  useSales,
  useSettings,
} from '@/hooks/useData'
import {
  buildItemSalesVelocityAudit,
  calculateCommercialProfitAnalysis,
  calculateCompanyPerformanceBreakdown,
  calculateMonthlyFinancialSeries,
  calculateProductIntelligence,
  calculateTpMrpComparison,
  isProductDeleted,
  roundBdt,
} from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { isExpiredDate } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import { printCommercialProfitReport } from '@/utils/printTemplates'
import type { ProductClassification } from '@/types'

type CommercialPreset = 'today' | 'yesterday' | 'week' | 'month' | 'custom'
type CommercialTab = 'overview' | 'pharmacy_split' | 'profitability' | 'company_charts' | 'tp_mrp'

function getCommercialPresetRange(
  preset: Exclude<CommercialPreset, 'custom'>
): { from: string; to: string } {
  const now = new Date()
  const today = format(now, 'yyyy-MM-dd')
  switch (preset) {
    case 'today':
      return { from: today, to: today }
    case 'yesterday': {
      const y = format(subDays(now, 1), 'yyyy-MM-dd')
      return { from: y, to: y }
    }
    case 'week':
      return { from: format(startOfWeek(now, { weekStartsOn: 6 }), 'yyyy-MM-dd'), to: today }
    case 'month':
      return { from: format(startOfMonth(now), 'yyyy-MM-dd'), to: today }
  }
}

export function CommercialProfitPage() {
  const sales = useSales()
  const saleItems = useSaleItems()
  const returns = useReturns()
  const products = useProducts()
  const batches = useBatches()
  const categories = useCategories()
  const expenses = useExpenses()
  const settings = useSettings()

  const [tab, setTab] = useState<CommercialTab>('overview')
  const [preset, setPreset] = useState<CommercialPreset>('month')
  const [dateFrom, setDateFrom] = useState<string>(() => getCommercialPresetRange('month').from)
  const [dateTo, setDateTo] = useState<string>(() => getCommercialPresetRange('month').to)
  const [classificationFilter, setClassificationFilter] = useState<'all' | ProductClassification>('all')
  const [productIdFilter, setProductIdFilter] = useState('all')
  const [categoryIdFilter, setCategoryIdFilter] = useState('all')
  const [manufacturerFilter, setManufacturerFilter] = useState('all')

  const companyPerformance = useMemo(
    () =>
      calculateCompanyPerformanceBreakdown({
        sales,
        saleItems,
        products,
        expenses,
        dateFrom,
        dateTo,
      }),
    [sales, saleItems, products, expenses, dateFrom, dateTo]
  )

  const slowMovingStock = useMemo(() => {
    const audit = buildItemSalesVelocityAudit({ products, batches, sales, saleItems })
    return audit
      .filter((r) => r.physicalStock > 0 && (r.auditStatus === 'no_recent_sales' || r.auditStatus === 'overstock_slow'))
      .slice(0, 10)
  }, [products, batches, sales, saleItems])

  const slowStockChartData = useMemo(() => {
    const intelSummary = calculateProductIntelligence({ products, batches, sales, saleItems })
    const tpValueByProduct = new Map<string, number>()
    for (const b of batches) {
      if (b.quantity <= 0 || b.status !== 'active' || isExpiredDate(b.expiryDate)) continue
      tpValueByProduct.set(
        b.productId,
        roundBdt((tpValueByProduct.get(b.productId) ?? 0) + b.quantity * b.purchasePrice)
      )
    }

    const rows: {
      productId: string
      productName: string
      tiedUpTpValue: number
      availableUnits: number
      classification: '90+ Days' | '60+ Days' | '30+ Days'
    }[] = []

    for (const p of products) {
      if (p.isService || isProductDeleted(p)) continue
      const intel = intelSummary.byProductId.get(p.id)
      if (!intel || intel.availableBatchStock <= 0) continue
      if (!intel.slowMoving90 && !intel.slowMoving60 && !intel.slowMoving30) continue

      const classification: '90+ Days' | '60+ Days' | '30+ Days' = intel.slowMoving90
        ? '90+ Days'
        : intel.slowMoving60
          ? '60+ Days'
          : '30+ Days'

      rows.push({
        productId: p.id,
        productName: p.name,
        tiedUpTpValue: tpValueByProduct.get(p.id) ?? roundBdt(intel.availableBatchStock * p.purchasePrice),
        availableUnits: intel.availableBatchStock,
        classification,
      })
    }

    return rows.sort((a, b) => b.tiedUpTpValue - a.tiedUpTpValue).slice(0, 8)
  }, [products, batches, sales, saleItems])

  const handleSelectPreset = (next: Exclude<CommercialPreset, 'custom'>) => {
    const r = getCommercialPresetRange(next)
    setPreset(next)
    setDateFrom(r.from)
    setDateTo(r.to)
  }

  const activeProducts = useMemo(
    () => products.filter((p) => !isProductDeleted(p)),
    [products]
  )

  const manufacturers = useMemo(() => {
    const set = new Set<string>()
    for (const p of activeProducts) {
      if (p.manufacturer) set.add(p.manufacturer)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [activeProducts])

  const analysis = useMemo(
    () =>
      calculateCommercialProfitAnalysis({
        sales,
        saleItems,
        products,
        expenses,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        classificationFilter,
        productIdFilter,
        categoryIdFilter,
        manufacturerFilter,
      }),
    [
      sales,
      saleItems,
      products,
      expenses,
      dateFrom,
      dateTo,
      classificationFilter,
      productIdFilter,
      categoryIdFilter,
      manufacturerFilter,
    ]
  )

  const monthlyTrend = useMemo(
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

  const tpMrpRows = useMemo(
    () => calculateTpMrpComparison(products, batches),
    [products, batches]
  )

  const periodLabel = `${dateFrom || 'Start'} to ${dateTo || 'Today'}`

  const handleExportCsv = () => {
    if (tab === 'pharmacy_split') {
      exportToCsv(
        analysis.classificationBreakdown.map((r) => ({
          Classification: r.label,
          NetUnitsSold: r.netUnitsSold,
          GrossSalesBDT: r.grossSales,
          ItemDiscountsBDT: r.itemDiscounts,
          InvoiceDiscountsBDT: r.invoiceDiscounts,
          ReturnsBDT: r.returnsSubtotal,
          NetSalesBDT: r.netSales,
          COGS_BDT: r.cogs,
          GrossProfitBDT: r.grossProfit,
          GrossMarginPct: r.grossMarginPct,
        })),
        `pharmacy-vs-non-pharmacy-${dateFrom || 'all'}.csv`
      )
    } else if (tab === 'tp_mrp') {
      exportToCsv(
        tpMrpRows.map((r) => ({
          Product: r.productName,
          SKU: r.sku,
          Manufacturer: r.manufacturer,
          Type: r.productType === 'non_pharmacy' ? 'Non-Pharmacy' : 'Pharmacy',
          WeightedBatchTP: r.weightedBatchTp,
          SellingPrice: r.sellingPrice,
          MRP: r.mrp,
          SellingMarginPct: r.sellingMarginPct,
          MrpMarginPct: r.mrpMarginPct,
          AvailableUnits: r.availableUnits,
        })),
        `tp-mrp-comparison-${new Date().toISOString().slice(0, 10)}.csv`
      )
    } else {
      exportToCsv(
        analysis.productBreakdown.map((p) => ({
          Product: p.productName,
          SKU: p.sku,
          Category: p.categoryName,
          Manufacturer: p.manufacturer,
          Type: p.productType === 'non_pharmacy' ? 'Non-Pharmacy' : 'Pharmacy',
          NetUnitsSold: p.netUnitsSold,
          GrossSalesBDT: p.grossSales,
          DiscountsBDT: p.discountsTotal,
          ReturnsBDT: p.returnsSubtotal,
          NetSalesBDT: p.netSales,
          COGS_BDT: p.cogs,
          GrossProfitBDT: p.grossProfit,
          GrossMarginPct: p.grossMarginPct,
        })),
        `commercial-profitability-${dateFrom || 'all'}.csv`
      )
    }
    toast.success('Exported Commercial & Profit report to CSV')
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Commercial & Profit Analytics"
        subtitle="Revenue, item/invoice discounts, return-adjusted net sales, separate VAT liability, batch-level FEFO COGS, operating expenses, TP-MRP margins, and Pharmacy vs Non-Pharmacy allocation."
        breadcrumbs={[{ label: 'Finance & System' }, { label: 'Commercial & Profit' }]}
        actions={
          <>
            <Button variant="secondary" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
            <Button
              onClick={() =>
                printCommercialProfitReport({
                  periodLabel,
                  grossSales: analysis.grossSales,
                  itemDiscounts: analysis.itemDiscounts,
                  invoiceDiscounts: analysis.invoiceDiscounts,
                  returnsSubtotal: analysis.returnsSubtotal,
                  netSales: analysis.netSales,
                  netVatLiability: analysis.netVatLiability,
                  cogs: analysis.cogs,
                  grossProfit: analysis.grossProfit,
                  operatingExpenses: analysis.operatingExpenses,
                  netOperatingProfit: analysis.netOperatingProfit,
                  grossProfitMargin: analysis.grossProfitMargin,
                  netProfitMargin: analysis.netProfitMargin,
                  classificationRows: analysis.classificationBreakdown,
                  settings,
                })
              }
            >
              <Printer className="h-3.5 w-3.5" />
              Print Report
            </Button>
          </>
        }
      />

      {/* Filter Bar */}
      <Card className="p-3.5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#202B3C] mr-1">
              <Calendar className="h-3.5 w-3.5 text-[#328CC6]" />
              Period:
            </span>
            {(
              [
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['week', 'This Week'],
                ['month', 'This Month'],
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
            <Input
              type="date"
              aria-label="Commercial date from"
              className="h-8 w-36 text-xs"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value)
                setPreset('custom')
              }}
            />
            <span className="text-[11px] text-[#7B8494]">to</span>
            <Input
              type="date"
              aria-label="Commercial date to"
              className="h-8 w-36 text-xs"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value)
                setPreset('custom')
              }}
            />
            <Badge variant="primary">{periodLabel}</Badge>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-1 border-t border-[#F1F5F9]">
          <Select
            aria-label="Filter by Pharmacy or Non-Pharmacy"
            className="h-8 text-xs"
            value={classificationFilter}
            onChange={(e) => setClassificationFilter(e.target.value as 'all' | ProductClassification)}
          >
            <option value="all">All Classifications</option>
            <option value="pharmacy">Pharmacy Only</option>
            <option value="non_pharmacy">Non-Pharmacy Only</option>
          </Select>
          <Select
            aria-label="Filter by category"
            className="h-8 text-xs"
            value={categoryIdFilter}
            onChange={(e) => setCategoryIdFilter(e.target.value)}
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter by manufacturer"
            className="h-8 text-xs"
            value={manufacturerFilter}
            onChange={(e) => setManufacturerFilter(e.target.value)}
          >
            <option value="all">All Manufacturers</option>
            {manufacturers.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter by product"
            className="h-8 text-xs"
            value={productIdFilter}
            onChange={(e) => setProductIdFilter(e.target.value)}
          >
            <option value="all">All Products</option>
            {activeProducts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.sku})
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {/* 10 Commercial Financial KPI Cards (Strict Separation of Revenue, VAT, COGS, Expenses, Profit) */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <StatCard
          label="Gross Sales"
          value={formatCurrency(analysis.grossSales)}
          subtext={`${analysis.totalNetUnits} net units · ${analysis.invoicesCount} inv`}
          icon={<Banknote className="h-4 w-4" />}
          tone="neutral"
        />
        <StatCard
          label="Item + Invoice Discounts"
          value={formatCurrency(analysis.totalDiscounts)}
          subtext={`Item ${formatCurrency(analysis.itemDiscounts)} · Inv ${formatCurrency(analysis.invoiceDiscounts)}`}
          icon={<TrendingDown className="h-4 w-4" />}
          tone="warning"
        />
        <StatCard
          label="Returns (Ex-VAT)"
          value={formatCurrency(analysis.returnsSubtotal)}
          subtext={`Return VAT: ${formatCurrency(analysis.returnVat)}`}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone="danger"
        />
        <StatCard
          label="Net Sales (Ex-VAT)"
          value={formatCurrency(analysis.netSales)}
          subtext="Revenue excluding VAT"
          icon={<Banknote className="h-4 w-4" />}
          tone="primary"
        />
        <StatCard
          label="VAT Liability (Separate)"
          value={formatCurrency(analysis.netVatLiability)}
          subtext={`Sales VAT ${formatCurrency(analysis.salesVat)} (Not profit)`}
          icon={<Receipt className="h-4 w-4" />}
          tone="neutral"
        />

        <StatCard
          label="Batch COGS (FEFO TP)"
          value={formatCurrency(analysis.cogs)}
          subtext="Actual per-batch cost"
          icon={<Banknote className="h-4 w-4" />}
          tone="neutral"
        />
        <StatCard
          label="Gross Profit"
          value={formatCurrency(analysis.grossProfit)}
          subtext={`Gross Margin: ${analysis.grossProfitMargin.toFixed(2)}%`}
          icon={<TrendingUp className="h-4 w-4" />}
          tone={analysis.grossProfit >= 0 ? 'success' : 'danger'}
        />
        <StatCard
          label="Operating Expenses"
          value={formatCurrency(analysis.operatingExpenses)}
          subtext={`${analysis.expenseBreakdown.length} categories`}
          icon={<TrendingDown className="h-4 w-4" />}
          tone="danger"
        />
        <StatCard
          label="Net Operating Profit"
          value={formatCurrency(analysis.netOperatingProfit)}
          subtext={`Net Margin: ${analysis.netProfitMargin.toFixed(2)}%`}
          icon={<TrendingUp className="h-4 w-4" />}
          tone={analysis.netOperatingProfit >= 0 ? 'success' : 'danger'}
        />
        <StatCard
          label="Gross / Net Margin %"
          value={`${analysis.grossProfitMargin.toFixed(1)}% / ${analysis.netProfitMargin.toFixed(1)}%`}
          subtext="VAT excluded from both"
          icon={<Percent className="h-4 w-4" />}
          tone="primary"
        />
      </div>

      {/* Sub-view Tabs */}
      <Card className="p-2.5 flex flex-wrap items-center gap-1.5">
        {(
          [
            ['overview', 'Trends & Expenses'],
            ['pharmacy_split', 'Pharmacy vs Non-Pharmacy'],
            ['profitability', 'Product & Category Profit'],
            ['company_charts', 'Company Performance & Top/Slow'],
            ['tp_mrp', 'TP vs MRP Comparison'],
          ] as const
        ).map(([key, label]) => (
          <Button
            key={key}
            size="sm"
            variant={tab === key ? 'primary' : 'secondary'}
            onClick={() => setTab(key)}
          >
            {label}
          </Button>
        ))}
      </Card>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="p-4">
            <h3 className="text-sm font-bold text-[#202B3C] mb-2">
              Daily Profit Trend (Selected Period, BDT)
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analysis.dailyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5EAF0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#7B8494' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#7B8494' }} />
                  <Tooltip formatter={(val: number) => formatCurrency(val)} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="netSales" name="Net Sales" fill="#328CC6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="grossProfit" name="Gross Profit" fill="#299D50" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="netProfit" name="Net Profit" fill="#E6A23C" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card className="p-4">
            <h3 className="text-sm font-bold text-[#202B3C] mb-2">
              Monthly Profit Trend (Last 6 Months, BDT)
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5EAF0" />
                  <XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: '#7B8494' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#7B8494' }} />
                  <Tooltip formatter={(val: number) => formatCurrency(val)} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line type="monotone" dataKey="netSales" name="Net Sales" stroke="#328CC6" strokeWidth={2.5} />
                  <Line type="monotone" dataKey="grossProfit" name="Gross Profit" stroke="#299D50" strokeWidth={2.5} />
                  <Line type="monotone" dataKey="netProfit" name="Net Profit" stroke="#E6A23C" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card className="p-4 lg:col-span-2">
            <h3 className="text-sm font-bold text-[#202B3C] mb-2">
              Operating Expense Category Breakdown
            </h3>
            {analysis.expenseBreakdown.length === 0 ? (
              <p className="text-xs text-[#7B8494] py-4">No operating expenses recorded in this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] border-y border-[#E5EAF0]">
                    <tr>
                      <th className="p-2">Expense Category</th>
                      <th className="p-2 text-right">Entries</th>
                      <th className="p-2 text-right">Amount (BDT)</th>
                      <th className="p-2 text-right">Share %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {analysis.expenseBreakdown.map((e) => (
                      <tr key={e.category}>
                        <td className="p-2 font-medium">{e.category}</td>
                        <td className="p-2 text-right">{e.count}</td>
                        <td className="p-2 text-right font-semibold text-[#D94B4B]">
                          {formatCurrency(e.amount)}
                        </td>
                        <td className="p-2 text-right">{e.sharePct.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'pharmacy_split' && (
        <Card className="p-4 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-[#202B3C]">
              Pharmacy vs Non-Pharmacy Sales &amp; Profitability (Mixed Invoices Allocated at Item Level)
            </h3>
            <p className="text-[11px] text-[#7B8494]">
              Invoice-level discounts are prorated accurately across items on mixed invoices; VAT is excluded from Net Sales and Profit.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-y border-[#E5EAF0]">
                <tr>
                  <th className="p-2">Classification</th>
                  <th className="p-2 text-right">Net Qty</th>
                  <th className="p-2 text-right">Gross Sales</th>
                  <th className="p-2 text-right">Item Disc.</th>
                  <th className="p-2 text-right">Invoice Disc.</th>
                  <th className="p-2 text-right">Returns</th>
                  <th className="p-2 text-right">Net Sales</th>
                  <th className="p-2 text-right">COGS</th>
                  <th className="p-2 text-right">Gross Profit</th>
                  <th className="p-2 text-right">Margin %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {analysis.classificationBreakdown.map((row) => (
                  <tr key={row.classification}>
                    <td className="p-2 font-semibold">{row.label}</td>
                    <td className="p-2 text-right">{row.netUnitsSold}</td>
                    <td className="p-2 text-right">{formatCurrency(row.grossSales)}</td>
                    <td className="p-2 text-right">{formatCurrency(row.itemDiscounts)}</td>
                    <td className="p-2 text-right">{formatCurrency(row.invoiceDiscounts)}</td>
                    <td className="p-2 text-right text-[#D94B4B]">{formatCurrency(row.returnsSubtotal)}</td>
                    <td className="p-2 text-right font-bold text-[#328CC6]">{formatCurrency(row.netSales)}</td>
                    <td className="p-2 text-right">{formatCurrency(row.cogs)}</td>
                    <td
                      className={`p-2 text-right font-bold ${
                        row.grossProfit >= 0 ? 'text-[#299D50]' : 'text-[#D94B4B]'
                      }`}
                    >
                      {formatCurrency(row.grossProfit)}
                    </td>
                    <td className="p-2 text-right font-semibold">{row.grossMarginPct.toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'profitability' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Card className="p-3.5">
              <div className="text-xs font-bold text-[#299D50] mb-2">
                Best-Performing Products ({analysis.bestPerformingProducts.length})
              </div>
              <div className="space-y-1.5 text-xs">
                {analysis.bestPerformingProducts.map((p) => (
                  <div key={p.productId} className="flex justify-between gap-2">
                    <span className="truncate font-medium">{p.productName}</span>
                    <span className="font-bold text-[#299D50] shrink-0">
                      {formatCurrency(p.grossProfit)} ({p.grossMarginPct.toFixed(1)}%)
                    </span>
                  </div>
                ))}
                {analysis.bestPerformingProducts.length === 0 && (
                  <span className="text-[#7B8494]">No profitable sales in period.</span>
                )}
              </div>
            </Card>

            <Card className="p-3.5">
              <div className="text-xs font-bold text-[#B87514] mb-2">
                Low-Margin Products (&lt;15%) ({analysis.lowMarginProducts.length})
              </div>
              <div className="space-y-1.5 text-xs">
                {analysis.lowMarginProducts.slice(0, 5).map((p) => (
                  <div key={p.productId} className="flex justify-between gap-2">
                    <span className="truncate font-medium">{p.productName}</span>
                    <span className="font-bold text-[#B87514] shrink-0">
                      {p.grossMarginPct.toFixed(1)}%
                    </span>
                  </div>
                ))}
                {analysis.lowMarginProducts.length === 0 && (
                  <span className="text-[#7B8494]">No low-margin items detected.</span>
                )}
              </div>
            </Card>

            <Card className="p-3.5">
              <div className="text-xs font-bold text-[#D94B4B] mb-2">
                Loss-Making Products ({analysis.lossMakingProducts.length})
              </div>
              <div className="space-y-1.5 text-xs">
                {analysis.lossMakingProducts.slice(0, 5).map((p) => (
                  <div key={p.productId} className="flex justify-between gap-2">
                    <span className="truncate font-medium">{p.productName}</span>
                    <span className="font-bold text-[#D94B4B] shrink-0">
                      {formatCurrency(p.grossProfit)}
                    </span>
                  </div>
                ))}
                {analysis.lossMakingProducts.length === 0 && (
                  <span className="text-[#7B8494]">No loss-making sales in period.</span>
                )}
              </div>
            </Card>
          </div>

          <Card className="p-4">
            <h3 className="text-sm font-bold text-[#202B3C] mb-2">Category-Wise Profitability</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] border-y border-[#E5EAF0]">
                  <tr>
                    <th className="p-2">Category</th>
                    <th className="p-2 text-right">Net Units</th>
                    <th className="p-2 text-right">Net Sales</th>
                    <th className="p-2 text-right">COGS</th>
                    <th className="p-2 text-right">Gross Profit</th>
                    <th className="p-2 text-right">Margin %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {analysis.categoryBreakdown.map((c) => (
                    <tr key={c.categoryId}>
                      <td className="p-2 font-medium">{c.categoryName}</td>
                      <td className="p-2 text-right">{c.netUnitsSold}</td>
                      <td className="p-2 text-right font-semibold text-[#328CC6]">
                        {formatCurrency(c.netSales)}
                      </td>
                      <td className="p-2 text-right">{formatCurrency(c.cogs)}</td>
                      <td className="p-2 text-right font-bold text-[#299D50]">
                        {formatCurrency(c.grossProfit)}
                      </td>
                      <td className="p-2 text-right">{c.grossMarginPct.toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-4">
            <h3 className="text-sm font-bold text-[#202B3C] mb-2">Product-Wise Profitability</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] border-y border-[#E5EAF0]">
                  <tr>
                    <th className="p-2">Product</th>
                    <th className="p-2">Type</th>
                    <th className="p-2 text-right">Net Qty</th>
                    <th className="p-2 text-right">Net Sales</th>
                    <th className="p-2 text-right">COGS</th>
                    <th className="p-2 text-right">Gross Profit</th>
                    <th className="p-2 text-right">Margin %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {analysis.productBreakdown.map((p) => (
                    <tr key={p.productId}>
                      <td className="p-2">
                        <div className="font-medium">{p.productName}</div>
                        <div className="text-[10px] text-[#7B8494]">
                          {p.sku} • {p.categoryName}
                        </div>
                      </td>
                      <td className="p-2">
                        <Badge variant={p.productType === 'non_pharmacy' ? 'warning' : 'primary'}>
                          {p.productType === 'non_pharmacy' ? 'Non-Pharmacy' : 'Pharmacy'}
                        </Badge>
                      </td>
                      <td className="p-2 text-right">{p.netUnitsSold}</td>
                      <td className="p-2 text-right font-semibold text-[#328CC6]">
                        {formatCurrency(p.netSales)}
                      </td>
                      <td className="p-2 text-right">{formatCurrency(p.cogs)}</td>
                      <td
                        className={`p-2 text-right font-bold ${
                          p.grossProfit >= 0 ? 'text-[#299D50]' : 'text-[#D94B4B]'
                        }`}
                      >
                        {formatCurrency(p.grossProfit)}
                      </td>
                      <td className="p-2 text-right">{p.grossMarginPct.toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'company_charts' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-bold text-[#202B3C]">
                  Company (Manufacturer) Performance Breakdown
                </h3>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    exportToCsv(
                      companyPerformance.map((c) => ({
                        Company: c.companyName,
                        ProductsSold: c.distinctProducts,
                        NetUnits: c.netUnitsSold,
                        NetSalesBDT: c.netSales,
                        COGS_BDT: c.cogs,
                        GrossProfitBDT: c.grossProfit,
                        GrossMarginPct: c.grossMarginPct,
                        AllocatedExpenseBDT: c.allocatedExpense,
                        EstNetProfitAllocatedBDT: c.estimatedNetProfit,
                      })),
                      'company-performance-breakdown.csv'
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </Button>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={companyPerformance.slice(0, 8)}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5EAF0" />
                    <XAxis dataKey="companyName" tick={{ fontSize: 10, fill: '#7B8494' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#7B8494' }} />
                    <Tooltip formatter={(val: number) => formatCurrency(val)} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="netSales" name="Net Sales" fill="#328CC6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="grossProfit" name="Gross Profit" fill="#299D50" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-4">
              <h3 className="text-sm font-bold text-[#202B3C] mb-2">
                Top-Selling Revenue Earners
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analysis.bestPerformingProducts.slice(0, 8)}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5EAF0" />
                    <XAxis dataKey="productName" tick={{ fontSize: 10, fill: '#7B8494' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#7B8494' }} />
                    <Tooltip formatter={(val: number) => formatCurrency(val)} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="netSales" name="Top Revenue" fill="#328CC6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="grossProfit" name="Gross Profit" fill="#299D50" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div>
                <h3 className="text-sm font-bold text-[#202B3C]">
                  Slow-Moving Stock Chart — Top 8 by Tied-Up TP Value (30 / 60 / 90 Days)
                </h3>
                <p className="text-[11px] text-[#7B8494]">
                  Products classified by highest applicable slow-moving threshold (90+ &gt; 60+ &gt; 30+ days unsold) without duplication.
                </p>
              </div>
              <Badge variant="warning">{slowStockChartData.length} item(s) charted</Badge>
            </div>
            {slowStockChartData.length === 0 ? (
              <p className="text-xs text-[#7B8494] py-8 text-center">
                No products currently meet the 30 / 60 / 90-day slow-moving threshold.
              </p>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={slowStockChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5EAF0" />
                    <XAxis dataKey="productName" tick={{ fontSize: 10, fill: '#7B8494' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#7B8494' }} />
                    <Tooltip
                      formatter={(val: number, _name: string, item: { payload?: { classification?: string; availableUnits?: number } }) => [
                        `${formatCurrency(val)} (${item.payload?.classification ?? ''} • ${item.payload?.availableUnits ?? 0} units)`,
                        'Tied-Up TP Value',
                      ]}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="tiedUpTpValue" name="Tied-Up TP Value (BDT)" fill="#D97706" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="overflow-x-auto">
              <div className="px-4 py-2.5 border-b border-[#E5EAF0]">
                <div className="font-bold text-xs text-[#202B3C]">
                  Pharmaceutical Company Sales &amp; Profit Table ({companyPerformance.length})
                </div>
                <p className="text-[10px] text-[#7B8494] mt-0.5">
                  Allocated Expense = Store Operating Expenses × (Company Net Sales / Total Net Sales). Est. Net Profit (Allocated) = Gross Profit − Allocated Expense (pro-rata estimate, not direct company accounting).
                </p>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                  <tr>
                    <th className="p-2.5 font-semibold">Company</th>
                    <th className="p-2.5 font-semibold text-right">Net Units</th>
                    <th className="p-2.5 font-semibold text-right">Net Sales</th>
                    <th className="p-2.5 font-semibold text-right">Gross Profit</th>
                    <th className="p-2.5 font-semibold text-right">Allocated Expense</th>
                    <th className="p-2.5 font-semibold text-right">Est. Net Profit (Allocated)</th>
                    <th className="p-2.5 font-semibold text-right">Gross %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {companyPerformance.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-5 text-center text-[#7B8494]">
                        No sales in selected date range.
                      </td>
                    </tr>
                  ) : (
                    companyPerformance.map((c) => (
                      <tr key={c.companyName}>
                        <td className="p-2.5 font-semibold">{c.companyName}</td>
                        <td className="p-2.5 text-right">{c.netUnitsSold}</td>
                        <td className="p-2.5 text-right font-semibold text-[#328CC6]">{formatCurrency(c.netSales)}</td>
                        <td className="p-2.5 text-right font-bold text-[#299D50]">{formatCurrency(c.grossProfit)}</td>
                        <td className="p-2.5 text-right text-[#D94B4B]">{formatCurrency(c.allocatedExpense)}</td>
                        <td
                          className={`p-2.5 text-right font-bold ${
                            c.estimatedNetProfit >= 0 ? 'text-[#299D50]' : 'text-[#D94B4B]'
                          }`}
                        >
                          {formatCurrency(c.estimatedNetProfit)}
                        </td>
                        <td className="p-2.5 text-right">{c.grossMarginPct.toFixed(1)}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </Card>

            <Card className="overflow-x-auto">
              <div className="px-4 py-2.5 border-b border-[#E5EAF0] font-bold text-xs text-[#D94B4B]">
                Slow-Moving Stock at Expiry / Capital Risk ({slowMovingStock.length})
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                  <tr>
                    <th className="p-2.5 font-semibold">Product</th>
                    <th className="p-2.5 font-semibold text-right">Sellable Stock</th>
                    <th className="p-2.5 font-semibold text-right">90d Net Sold</th>
                    <th className="p-2.5 font-semibold">Risk Band</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {slowMovingStock.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-5 text-center text-[#7B8494]">
                        No slow-moving stock alerts detected.
                      </td>
                    </tr>
                  ) : (
                    slowMovingStock.map((s) => (
                      <tr key={s.productId}>
                        <td className="p-2.5 font-semibold">{s.productName}</td>
                        <td className="p-2.5 text-right">{s.physicalStock} {s.unit}</td>
                        <td className="p-2.5 text-right">{s.unitsSold90d}</td>
                        <td className="p-2.5">
                          <Badge variant="warning">
                            {s.auditStatus === 'no_recent_sales' ? '90+ Days No Sales' : `Overstock (${s.daysOfCover ?? '—'}d cover)`}
                          </Badge>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </Card>
          </div>
        </div>
      )}

      {tab === 'tp_mrp' && (
        <Card className="p-4">
          <h3 className="text-sm font-bold text-[#202B3C] mb-1">
            Trade Price (Weighted Batch TP) vs Selling Price &amp; MRP Comparison
          </h3>
          <p className="text-[11px] text-[#7B8494] mb-3">
            Uses active non-expired batch weighted TP cost to calculate exact per-unit margin against Selling Price and MRP.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-y border-[#E5EAF0]">
                <tr>
                  <th className="p-2">Product</th>
                  <th className="p-2 text-right">Avail Qty</th>
                  <th className="p-2 text-right">Batch TP</th>
                  <th className="p-2 text-right">Selling Price</th>
                  <th className="p-2 text-right">MRP</th>
                  <th className="p-2 text-right">Profit With MRP (৳)</th>
                  <th className="p-2 text-right">Sell Margin %</th>
                  <th className="p-2 text-right">MRP Margin %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {tpMrpRows.map((r) => (
                  <tr key={r.productId}>
                    <td className="p-2">
                      <div className="font-medium">{r.productName}</div>
                      <div className="text-[10px] text-[#7B8494]">
                        {r.sku} • {r.manufacturer}
                      </div>
                    </td>
                    <td className="p-2 text-right">{r.availableUnits}</td>
                    <td className="p-2 text-right">{formatCurrency(r.weightedBatchTp)}</td>
                    <td className="p-2 text-right font-semibold text-[#328CC6]">
                      {formatCurrency(r.sellingPrice)}
                    </td>
                    <td className="p-2 text-right font-semibold">{formatCurrency(r.mrp)}</td>
                    <td
                      className={`p-2 text-right font-bold ${
                        r.mrpProfitPerUnit >= 0 ? 'text-[#299D50]' : 'text-[#D94B4B]'
                      }`}
                    >
                      {formatCurrency(r.mrpProfitPerUnit)}
                    </td>
                    <td className="p-2 text-right font-semibold text-[#299D50]">
                      {r.sellingMarginPct.toFixed(1)}%
                    </td>
                    <td className="p-2 text-right font-bold text-[#299D50]">
                      {r.mrpMarginPct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  )
}
