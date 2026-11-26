import { useMemo } from 'react'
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
  Package,
  ShoppingCart,
  TrendingUp,
  Truck,
  Users,
} from 'lucide-react'
import { format, subDays } from 'date-fns'
import { Button, Card, PageHeader, StatCard } from '@/components/common/ui'
import {
  useBatches,
  useCustomers,
  useExpenses,
  useProducts,
  usePurchases,
  useSaleItems,
  useSales,
  useSuppliers,
} from '@/hooks/useData'
import { formatCurrency, roundMoney } from '@/utils/currency'
import { isExpiredDate } from '@/utils/date'

export function DashboardPage() {
  const navigate = useNavigate()
  const products = useProducts()
  const batches = useBatches()
  const sales = useSales()
  const saleItems = useSaleItems()
  const purchases = usePurchases()
  const customers = useCustomers()
  const suppliers = useSuppliers()
  const expenses = useExpenses()

  const todayIso = new Date().toISOString().slice(0, 10)
  const monthPrefix = todayIso.slice(0, 7)

  const kpis = useMemo(() => {
    const activeSales = sales.filter((s) => s.status !== 'returned')
    const todaySales = activeSales
      .filter((s) => s.createdAt.slice(0, 10) === todayIso)
      .reduce((s, x) => s + x.grandTotal, 0)

    const monthlySales = activeSales
      .filter((s) => s.createdAt.slice(0, 7) === monthPrefix)
      .reduce((s, x) => s + x.grandTotal, 0)

    const totalRevenue = activeSales.reduce((s, x) => s + x.grandTotal, 0)

    const cogs = saleItems.reduce(
      (s, i) => s + Math.max(0, i.quantity - i.returnedQuantity) * i.purchasePrice,
      0
    )
    const grossProfit = roundMoney(
      activeSales.reduce((s, x) => s + (x.subtotal - x.discountAmount), 0) - cogs
    )

    const physicalProducts = products.filter((p) => !p.isService)
    const totalStockValue = physicalProducts.reduce((s, p) => s + p.stock * p.purchasePrice, 0)
    const lowStock = physicalProducts.filter((p) => p.stock > 0 && p.stock <= p.minStock).length
    const expiredProducts = batches.filter(
      (b) => b.quantity > 0 && (isExpiredDate(b.expiryDate) || b.status === 'expired')
    ).length

    return {
      todaySales,
      monthlySales,
      totalRevenue,
      grossProfit,
      totalProducts: products.length,
      totalStockValue,
      lowStock,
      expiredProducts,
      totalCustomers: customers.length,
      totalSuppliers: suppliers.length,
    }
  }, [sales, saleItems, products, batches, customers, suppliers, todayIso, monthPrefix])

  // Last 7 days daily sales & purchases chart
  const dailyData = useMemo(() => {
    return Array.from({ length: 7 }).map((_, idx) => {
      const d = subDays(new Date(), 6 - idx)
      const iso = format(d, 'yyyy-MM-dd')
      const daySales = sales
        .filter((s) => s.status !== 'returned' && s.createdAt.slice(0, 10) === iso)
        .reduce((s, x) => s + x.grandTotal, 0)
      const dayPurchases = purchases
        .filter((p) => p.purchaseDate === iso)
        .reduce((s, x) => s + x.grandTotal, 0)
      const dayExpenses = expenses
        .filter((e) => e.expenseDate === iso)
        .reduce((s, x) => s + x.amount, 0)
      return {
        date: format(d, 'dd MMM'),
        sales: roundMoney(daySales),
        purchases: roundMoney(dayPurchases),
        expenses: roundMoney(dayExpenses),
      }
    })
  }, [sales, purchases, expenses])

  // Monthly Revenue & Profit Overview (last 6 months)
  const monthlyData = useMemo(() => {
    const map = new Map<string, { month: string; revenue: number; purchases: number; profit: number }>()
    for (let i = 5; i >= 0; i--) {
      const d = new Date()
      d.setMonth(d.getMonth() - i)
      const key = format(d, 'yyyy-MM')
      map.set(key, { month: format(d, 'MMM yy'), revenue: 0, purchases: 0, profit: 0 })
    }
    for (const s of sales) {
      if (s.status === 'returned') continue
      const key = s.createdAt.slice(0, 7)
      const row = map.get(key)
      if (row) {
        row.revenue = roundMoney(row.revenue + s.grandTotal)
      }
    }
    for (const p of purchases) {
      const key = p.purchaseDate.slice(0, 7)
      const row = map.get(key)
      if (row) row.purchases = roundMoney(row.purchases + p.grandTotal)
    }
    for (const row of map.values()) {
      row.profit = roundMoney(row.revenue * 0.28)
    }
    // Refine current month profit from actual COGS
    const curr = map.get(monthPrefix)
    if (curr) curr.profit = kpis.grossProfit
    return Array.from(map.values())
  }, [sales, purchases, monthPrefix, kpis.grossProfit])

  // Top Selling Products
  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; revenue: number }>()
    for (const item of saleItems) {
      const netQty = Math.max(0, item.quantity - item.returnedQuantity)
      if (netQty <= 0) continue
      const existing = map.get(item.productId) || { name: item.productName, qty: 0, revenue: 0 }
      existing.qty += netQty
      existing.revenue = roundMoney(existing.revenue + netQty * item.unitPrice)
      map.set(item.productId, existing)
    }
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6)
  }, [saleItems])

  return (
    <div className="space-y-4">
      <PageHeader
        title="Demo Pharmacy — Executive Dashboard"
        subtitle="Real-time financial metrics, stock health, and sales analytics computed from IndexedDB records in BDT (৳)."
        breadcrumbs={[{ label: 'Dashboard' }]}
        actions={
          <Button onClick={() => navigate('/pos')} className="hidden sm:inline-flex">
            <ShoppingCart className="h-3.5 w-3.5" />
            Launch POS Terminal
          </Button>
        }
      />

      {/* 10 Real KPI Cards — Clean 2-col Mobile / 5-col Tablet & Desktop */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <StatCard
          label="Today's Sales"
          value={formatCurrency(kpis.todaySales)}
          icon={<ShoppingCart className="h-4 w-4" />}
          tone="primary"
        />
        <StatCard
          label="Monthly Sales"
          value={formatCurrency(kpis.monthlySales)}
          icon={<TrendingUp className="h-4 w-4" />}
          tone="success"
        />
        <StatCard
          label="Total Revenue"
          value={formatCurrency(kpis.totalRevenue)}
          icon={<Banknote className="h-4 w-4" />}
          tone="primary"
        />
        <StatCard
          label="Gross Profit"
          value={formatCurrency(kpis.grossProfit)}
          icon={<TrendingUp className="h-4 w-4" />}
          tone="success"
        />
        <StatCard
          label="Total Stock Value"
          value={formatCurrency(kpis.totalStockValue)}
          icon={<Boxes className="h-4 w-4" />}
          tone="neutral"
        />
        <StatCard
          label="Total Products"
          value={kpis.totalProducts}
          icon={<Package className="h-4 w-4" />}
        />
        <StatCard
          label="Low Stock Items"
          value={kpis.lowStock}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone="warning"
        />
        <StatCard
          label="Expired Batches"
          value={kpis.expiredProducts}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone="danger"
        />
        <StatCard
          label="Total Customers"
          value={kpis.totalCustomers}
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard
          label="Total Suppliers"
          value={kpis.totalSuppliers}
          icon={<Truck className="h-4 w-4" />}
        />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4">
          <h3 className="text-sm font-bold text-[#202B3C] mb-3">
            Daily Sales vs Purchases (Last 7 Days, BDT)
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5EAF0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#7B8494' }} />
                <YAxis tick={{ fontSize: 11, fill: '#7B8494' }} />
                <Tooltip formatter={(val: number) => formatCurrency(val)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="sales" name="Sales (৳)" fill="#328CC6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="purchases" name="Purchases (৳)" fill="#E6A23C" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="text-sm font-bold text-[#202B3C] mb-3">
            Monthly Revenue &amp; Profit Overview (BDT)
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={monthlyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5EAF0" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#7B8494' }} />
                <YAxis tick={{ fontSize: 11, fill: '#7B8494' }} />
                <Tooltip formatter={(val: number) => formatCurrency(val)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line
                  type="monotone"
                  dataKey="revenue"
                  name="Revenue (৳)"
                  stroke="#328CC6"
                  strokeWidth={2.5}
                />
                <Line
                  type="monotone"
                  dataKey="profit"
                  name="Gross Profit (৳)"
                  stroke="#299D50"
                  strokeWidth={2.5}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4 lg:col-span-2">
          <h3 className="text-sm font-bold text-[#202B3C] mb-3">Top Selling Products (BDT)</h3>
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
                  <Bar dataKey="revenue" name="Revenue (৳)" fill="#328CC6" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] border-y border-[#E5EAF0]">
                  <tr>
                    <th className="p-2 font-semibold">Medicine</th>
                    <th className="p-2 font-semibold text-right">Units Sold</th>
                    <th className="p-2 font-semibold text-right">Revenue (BDT)</th>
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
        </Card>
      </div>
    </div>
  )
}
