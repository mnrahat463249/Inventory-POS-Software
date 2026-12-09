import { useMemo, useState } from 'react'
import {
  BookOpen,
  Building,
  CalendarRange,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  RotateCcw,
  Scale,
  Sparkles,
  Trash2,
  Vault,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
  StatCard,
} from '@/components/common/ui'
import {
  useAccounts,
  useBatches,
  useCashDrawers,
  useCustomers,
  useExpenses,
  useFiscalYears,
  useFixedAssets,
  useJournalEntries,
  usePayments,
  useProducts,
  useSaleItems,
  useSales,
  useSuppliers,
} from '@/hooks/useData'
import {
  closeCashDrawer,
  closeFiscalYear,
  createFiscalYear,
  createJournalEntry,
  disposeFixedAsset,
  openCashDrawer,
  reverseJournalEntry,
  saveAccount,
  saveFixedAsset,
  seedDefaultChartOfAccounts,
} from '@/services/pharmacyService'
import {
  calculateDailyCashDrawerSummary,
  calculateSimpleBalanceSheet,
  calculateTrialBalance,
  roundBdt,
  toLocalDateKey,
} from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { formatDate, formatDateTime } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import type { AccountType, JournalLine } from '@/types'

type AccountantTab = 'drawer' | 'journal' | 'coa' | 'assets' | 'fiscal' | 'statements'

export function AccountantPage() {
  const accounts = useAccounts()
  const journalEntries = useJournalEntries()
  const cashDrawers = useCashDrawers()
  const fixedAssets = useFixedAssets()
  const fiscalYears = useFiscalYears()
  const products = useProducts()
  const batches = useBatches()
  const sales = useSales()
  const saleItems = useSaleItems()
  const customers = useCustomers()
  const suppliers = useSuppliers()
  const payments = usePayments()
  const expenses = useExpenses()

  const todayDate = toLocalDateKey(new Date().toISOString())
  const [tab, setTab] = useState<AccountantTab>('drawer')

  // Cash Drawer state
  const [drawerDate, setDrawerDate] = useState(todayDate)
  const [openingFloat, setOpeningFloat] = useState('5000')
  const [manualIn, setManualIn] = useState('0')
  const [manualOut, setManualOut] = useState('0')
  const [countedClosing, setCountedClosing] = useState('')
  const [drawerNotes, setDrawerNotes] = useState('')

  // Journal state
  const [journalModalOpen, setJournalModalOpen] = useState(false)
  const [jDate, setJDate] = useState(todayDate)
  const [jDesc, setJDesc] = useState('')
  const [jRef, setJRef] = useState('')
  const [jLines, setJLines] = useState<{ accountId: string; debit: string; credit: string; memo: string }[]>([])

  // Account modal state
  const [accModalOpen, setAccModalOpen] = useState(false)
  const [accCode, setAccCode] = useState('')
  const [accName, setAccName] = useState('')
  const [accType, setAccType] = useState<AccountType>('asset')
  const [accDesc, setAccDesc] = useState('')

  // Asset modal state
  const [assetModalOpen, setAssetModalOpen] = useState(false)
  const [assetName, setAssetName] = useState('')
  const [assetCategory, setAssetCategory] = useState('Store Equipment')
  const [assetDate, setAssetDate] = useState(todayDate)
  const [assetCost, setAssetCost] = useState('')
  const [assetDep, setAssetDep] = useState('0')

  // Fiscal Year modal state
  const [fyModalOpen, setFyModalOpen] = useState(false)
  const [fyName, setFyName] = useState(`FY ${new Date().getFullYear()}-${new Date().getFullYear() + 1}`)
  const [fyStart, setFyStart] = useState(`${new Date().getFullYear()}-07-01`)
  const [fyEnd, setFyEnd] = useState(`${new Date().getFullYear() + 1}-06-30`)

  const activeDrawerForDate = useMemo(
    () => cashDrawers.find((d) => d.drawerDate === drawerDate),
    [cashDrawers, drawerDate]
  )

  const liveDrawerSummary = useMemo(
    () =>
      calculateDailyCashDrawerSummary({
        drawerDate,
        openingBalance: activeDrawerForDate?.openingBalance ?? (Number(openingFloat) || 0),
        manualCashIn: activeDrawerForDate?.manualCashIn ?? (Number(manualIn) || 0),
        manualCashOut: activeDrawerForDate?.manualCashOut ?? (Number(manualOut) || 0),
        countedClosingBalance:
          activeDrawerForDate?.countedClosingBalance !== undefined
            ? activeDrawerForDate.countedClosingBalance
            : countedClosing !== ''
              ? Number(countedClosing) || 0
              : undefined,
        payments,
        expenses,
      }),
    [drawerDate, activeDrawerForDate, openingFloat, manualIn, manualOut, countedClosing, payments, expenses]
  )

  const trialBalance = useMemo(
    () => calculateTrialBalance({ accounts, journalEntries }),
    [accounts, journalEntries]
  )

  const balanceSheet = useMemo(
    () =>
      calculateSimpleBalanceSheet({
        products,
        batches,
        sales,
        saleItems,
        customers,
        suppliers,
        payments,
        expenses,
        fixedAssets,
      }),
    [products, batches, sales, saleItems, customers, suppliers, payments, expenses, fixedAssets]
  )

  const openJournalModal = async () => {
    if (accounts.length === 0) {
      await seedDefaultChartOfAccounts()
    }
    const first = accounts[0]?.id || ''
    const second = accounts[1]?.id || first
    setJDate(todayDate)
    setJDesc('')
    setJRef('')
    setJLines([
      { accountId: first, debit: '0', credit: '0', memo: '' },
      { accountId: second, debit: '0', credit: '0', memo: '' },
    ])
    setJournalModalOpen(true)
  }

  const journalPreviewTotals = useMemo(() => {
    let dr = 0
    let cr = 0
    for (const l of jLines) {
      dr = roundBdt(dr + (Number(l.debit) || 0))
      cr = roundBdt(cr + (Number(l.credit) || 0))
    }
    return { dr, cr, balanced: dr > 0 && dr === cr }
  }, [jLines])

  const handlePostJournal = async () => {
    const resolvedLines: JournalLine[] = jLines.map((l) => {
      const acc = accounts.find((a) => a.id === l.accountId)
      return {
        accountId: l.accountId,
        accountCode: acc?.code || '0000',
        accountName: acc?.name || 'Unknown Account',
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        memo: l.memo.trim() || undefined,
      }
    })
    try {
      const created = await createJournalEntry({
        entryDate: jDate,
        description: jDesc,
        referenceNo: jRef,
        lines: resolvedLines,
      })
      toast.success(`Posted journal ${created.entryNumber} (Dr/Cr ${formatCurrency(created.totalDebit)})`)
      setJournalModalOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to post journal')
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Accountant & Double-Entry Ledger"
        subtitle="Daily cash drawer opening/closing reconciliation, Chart of Accounts, balanced Manual Journals, Fixed Assets, Fiscal Years, and Balance Sheet."
        breadcrumbs={[{ label: 'Finance & System' }, { label: 'Accountant' }]}
        actions={
          <>
            {accounts.length === 0 && (
              <Button
                variant="secondary"
                onClick={async () => {
                  const n = await seedDefaultChartOfAccounts()
                  toast.success(`Seeded ${n} standard pharmacy accounts`)
                }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Load Chart of Accounts
              </Button>
            )}
            <Button onClick={openJournalModal}>
              <Plus className="h-3.5 w-3.5" />
              New Manual Journal
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Total Store Assets"
          value={formatCurrency(balanceSheet.totalAssets)}
          subtext={`Inventory TP: ${formatCurrency(balanceSheet.inventoryCostValue)}`}
          icon={<Scale className="h-4 w-4" />}
          tone="primary"
        />
        <StatCard
          label="Total Liabilities"
          value={formatCurrency(balanceSheet.totalLiabilities)}
          subtext={`Payables: ${formatCurrency(balanceSheet.accountsPayable)} • VAT: ${formatCurrency(balanceSheet.vatPayable)}`}
          tone="danger"
        />
        <StatCard
          label="Owner Equity (Net)"
          value={formatCurrency(balanceSheet.impliedOwnerEquity)}
          subtext={`Net Profit: ${formatCurrency(balanceSheet.netOperatingProfit)}`}
          tone="success"
        />
        <StatCard
          label={`Cash Drawer (${drawerDate})`}
          value={formatCurrency(liveDrawerSummary.expectedClosingBalance)}
          subtext={activeDrawerForDate ? `Status: ${activeDrawerForDate.status.toUpperCase()}` : 'Not opened yet'}
          icon={<Vault className="h-4 w-4" />}
          tone="warning"
        />
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-[#E5EAF0] pb-2">
        {(
          [
            ['drawer', 'Daily Cash In-Out & Drawer'],
            ['journal', `Manual Journal (${journalEntries.length})`],
            ['coa', `Chart of Accounts (${accounts.length})`],
            ['assets', `Fixed Assets (${fixedAssets.filter((a) => a.status === 'active').length})`],
            ['fiscal', `Fiscal Years (${fiscalYears.length})`],
            ['statements', 'Trial Balance & Balance Sheet'],
          ] as [AccountantTab, string][]
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === k
                ? 'bg-[#328CC6] text-white'
                : 'bg-white border border-[#E5EAF0] text-[#202B3C] hover:bg-[#F8FAFC]'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* TAB 1: DAILY CASH IN-OUT & DRAWER */}
      {tab === 'drawer' && (
        <div className="space-y-4">
          <Card className="p-4 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5EAF0] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#202B3C]">Daily Cash Drawer Reconciliation</h3>
                <p className="text-[11px] text-[#7B8494]">
                  Reconciles morning opening cash float + daily cash sales against cash refunds, expenses, supplier payouts, and evening counted cash.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Label className="mb-0">Drawer Date:</Label>
                <Input
                  type="date"
                  value={drawerDate}
                  onChange={(e) => setDrawerDate(e.target.value)}
                  className="w-40 h-8"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5">
              <div className="rounded border border-[#E5EAF0] bg-[#F8FAFC] p-2.5">
                <span className="text-[#7B8494] block">Opening Float</span>
                <span className="font-bold text-sm">{formatCurrency(liveDrawerSummary.openingBalance)}</span>
              </div>
              <div className="rounded border border-[#E5EAF0] bg-[#E9F7EE] p-2.5">
                <span className="text-[#299D50] block">+ Cash Sales In</span>
                <span className="font-bold text-sm text-[#299D50]">{formatCurrency(liveDrawerSummary.cashSalesIn)}</span>
              </div>
              <div className="rounded border border-[#E5EAF0] bg-[#FEF2F2] p-2.5">
                <span className="text-[#D94B4B] block">− Cash Refunds</span>
                <span className="font-bold text-sm text-[#D94B4B]">{formatCurrency(liveDrawerSummary.cashRefundsOut)}</span>
              </div>
              <div className="rounded border border-[#E5EAF0] bg-[#FEF2F2] p-2.5">
                <span className="text-[#D94B4B] block">− Cash Expenses</span>
                <span className="font-bold text-sm text-[#D94B4B]">{formatCurrency(liveDrawerSummary.cashExpensesOut)}</span>
              </div>
              <div className="rounded border border-[#E5EAF0] bg-[#FEF2F2] p-2.5">
                <span className="text-[#D94B4B] block">− Supplier Cash</span>
                <span className="font-bold text-sm text-[#D94B4B]">{formatCurrency(liveDrawerSummary.cashSupplierPaymentsOut)}</span>
              </div>
              <div className="rounded border border-[#CBE3F3] bg-[#EBF5FB] p-2.5">
                <span className="text-[#328CC6] block">Expected Closing</span>
                <span className="font-extrabold text-sm text-[#328CC6]">
                  {formatCurrency(liveDrawerSummary.expectedClosingBalance)}
                </span>
              </div>
            </div>

            {activeDrawerForDate?.status === 'closed' ? (
              <div className="rounded-md border border-[#BBE5C8] bg-[#E9F7EE] p-3 flex flex-wrap justify-between items-center gap-2">
                <div>
                  <strong className="text-[#299D50]">Drawer Closed ({activeDrawerForDate.drawerDate})</strong>
                  <div className="text-[#5A6577]">
                    Counted Cash: <strong>{formatCurrency(activeDrawerForDate.countedClosingBalance ?? 0)}</strong> • Variance:{' '}
                    <strong className={(activeDrawerForDate.variance ?? 0) === 0 ? 'text-[#299D50]' : 'text-[#D94B4B]'}>
                      {formatCurrency(activeDrawerForDate.variance ?? 0)}
                    </strong>{' '}
                    (Closed by {activeDrawerForDate.closedBy})
                  </div>
                </div>
                <Badge variant="success">CLOSED</Badge>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
                <div>
                  <Label>Opening Cash Float (BDT)</Label>
                  <Input
                    type="number"
                    min="0"
                    value={activeDrawerForDate ? String(activeDrawerForDate.openingBalance) : openingFloat}
                    disabled={Boolean(activeDrawerForDate)}
                    onChange={(e) => setOpeningFloat(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Manual Cash In (+)</Label>
                  <Input
                    type="number"
                    min="0"
                    value={manualIn}
                    onChange={(e) => setManualIn(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Manual Cash Out (−)</Label>
                  <Input
                    type="number"
                    min="0"
                    value={manualOut}
                    onChange={(e) => setManualOut(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Evening Counted Cash</Label>
                  <Input
                    type="number"
                    min="0"
                    value={countedClosing}
                    onChange={(e) => setCountedClosing(e.target.value)}
                    placeholder={String(liveDrawerSummary.expectedClosingBalance)}
                  />
                </div>
                <div className="flex gap-1.5">
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      try {
                        await openCashDrawer({
                          drawerDate,
                          openingBalance: Number(openingFloat) || 0,
                          manualCashIn: Number(manualIn) || 0,
                          manualCashOut: Number(manualOut) || 0,
                          notes: drawerNotes,
                        })
                        toast.success(`Cash drawer saved/opened for ${drawerDate}`)
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Failed to open drawer')
                      }
                    }}
                  >
                    {activeDrawerForDate ? 'Update Open' : 'Open Drawer'}
                  </Button>
                  {activeDrawerForDate && (
                    <Button
                      onClick={async () => {
                        try {
                          const counted =
                            countedClosing !== ''
                              ? Number(countedClosing) || 0
                              : liveDrawerSummary.expectedClosingBalance
                          const closed = await closeCashDrawer({
                            drawerId: activeDrawerForDate.id,
                            countedClosingBalance: counted,
                            notes: drawerNotes,
                          })
                          toast.success(
                            `Closed drawer ${closed.drawerDate} (Variance: ${formatCurrency(closed.variance ?? 0)})`
                          )
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Failed to close drawer')
                        }
                      }}
                    >
                      <Lock className="h-3.5 w-3.5" />
                      Close Drawer
                    </Button>
                  )}
                </div>
              </div>
            )}
            <div>
              <Label>Drawer Notes (optional)</Label>
              <Input
                value={drawerNotes}
                onChange={(e) => setDrawerNotes(e.target.value)}
                placeholder="Shift handover remarks or variance explanation"
              />
            </div>
          </Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="p-2.5 font-semibold">Date</th>
                  <th className="p-2.5 font-semibold text-right">Opening</th>
                  <th className="p-2.5 font-semibold text-right">Cash Sales In</th>
                  <th className="p-2.5 font-semibold text-right">Cash Out</th>
                  <th className="p-2.5 font-semibold text-right">Expected Close</th>
                  <th className="p-2.5 font-semibold text-right">Counted Close</th>
                  <th className="p-2.5 font-semibold text-right">Variance</th>
                  <th className="p-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {cashDrawers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-[#7B8494]">
                      No cash drawer sessions recorded yet.
                    </td>
                  </tr>
                ) : (
                  cashDrawers.map((d) => (
                    <tr key={d.id}>
                      <td className="p-2.5 font-semibold">{d.drawerDate}</td>
                      <td className="p-2.5 text-right">{formatCurrency(d.openingBalance)}</td>
                      <td className="p-2.5 text-right text-[#299D50]">{formatCurrency(d.cashSalesIn)}</td>
                      <td className="p-2.5 text-right text-[#D94B4B]">
                        {formatCurrency(d.cashRefundsOut + d.cashExpensesOut + d.cashSupplierPaymentsOut + d.manualCashOut)}
                      </td>
                      <td className="p-2.5 text-right font-semibold">{formatCurrency(d.expectedClosingBalance)}</td>
                      <td className="p-2.5 text-right">
                        {d.countedClosingBalance !== undefined ? formatCurrency(d.countedClosingBalance) : '—'}
                      </td>
                      <td className="p-2.5 text-right font-bold">
                        {d.variance !== undefined ? formatCurrency(d.variance) : '—'}
                      </td>
                      <td className="p-2.5">
                        <Badge variant={d.status === 'closed' ? 'success' : 'warning'}>
                          {d.status.toUpperCase()}
                        </Badge>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {/* TAB 2: MANUAL JOURNAL */}
      {tab === 'journal' && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
              <tr>
                <th className="p-2.5 font-semibold">Entry #</th>
                <th className="p-2.5 font-semibold">Date</th>
                <th className="p-2.5 font-semibold">Description &amp; Lines</th>
                <th className="p-2.5 font-semibold text-right">Total Debit</th>
                <th className="p-2.5 font-semibold text-right">Total Credit</th>
                <th className="p-2.5 font-semibold">Status</th>
                <th className="p-2.5 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {journalEntries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-[#7B8494]">
                    No manual journal entries posted yet. Click &ldquo;New Manual Journal&rdquo; to post a balanced double-entry voucher.
                  </td>
                </tr>
              ) : (
                journalEntries.map((j) => (
                  <tr key={j.id}>
                    <td className="p-2.5 font-mono font-semibold text-[#328CC6] align-top">{j.entryNumber}</td>
                    <td className="p-2.5 whitespace-nowrap align-top">{j.entryDate}</td>
                    <td className="p-2.5">
                      <div className="font-semibold text-[#202B3C]">{j.description}</div>
                      <div className="mt-1 space-y-0.5 text-[11px] text-[#5A6577]">
                        {j.lines.map((l, idx) => (
                          <div key={idx}>
                            <span className="font-mono">{l.accountCode}</span> {l.accountName} —{' '}
                            {l.debit > 0 ? `Dr ${formatCurrency(l.debit)}` : `Cr ${formatCurrency(l.credit)}`}
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="p-2.5 text-right font-bold align-top">{formatCurrency(j.totalDebit)}</td>
                    <td className="p-2.5 text-right font-bold align-top">{formatCurrency(j.totalCredit)}</td>
                    <td className="p-2.5 align-top">
                      <Badge variant={j.status === 'posted' ? 'success' : 'default'}>
                        {j.status.toUpperCase()}
                      </Badge>
                    </td>
                    <td className="p-2.5 text-right align-top">
                      {j.status === 'posted' && !j.reversesEntryId && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            try {
                              const rev = await reverseJournalEntry(j.id)
                              toast.success(`Posted reversing entry ${rev.entryNumber}`)
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : 'Reversal failed')
                            }
                          }}
                        >
                          <RotateCcw className="h-3 w-3" />
                          Reverse
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </Card>
      )}

      {/* TAB 3: CHART OF ACCOUNTS */}
      {tab === 'coa' && (
        <div className="space-y-3">
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                const n = await seedDefaultChartOfAccounts()
                toast.info(n > 0 ? `Loaded ${n} standard accounts` : 'Chart of Accounts already populated')
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Load Standard COA
            </Button>
            <Button size="sm" onClick={() => setAccModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Add Account
            </Button>
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="p-2.5 font-semibold">Code</th>
                  <th className="p-2.5 font-semibold">Account Name</th>
                  <th className="p-2.5 font-semibold">Type</th>
                  <th className="p-2.5 font-semibold">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="p-2.5 font-mono font-bold text-[#328CC6]">{a.code}</td>
                    <td className="p-2.5 font-semibold text-[#202B3C]">{a.name}</td>
                    <td className="p-2.5">
                      <Badge variant="default">{a.type.toUpperCase()}</Badge>
                    </td>
                    <td className="p-2.5 text-[#5A6577]">{a.description || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {/* TAB 4: FIXED ASSETS */}
      {tab === 'assets' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setAssetModalOpen(true)}>
              <Building className="h-3.5 w-3.5" />
              Register Fixed Asset
            </Button>
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="p-2.5 font-semibold">Code</th>
                  <th className="p-2.5 font-semibold">Asset Name</th>
                  <th className="p-2.5 font-semibold">Category</th>
                  <th className="p-2.5 font-semibold">Purchase Date</th>
                  <th className="p-2.5 font-semibold text-right">Purchase Cost</th>
                  <th className="p-2.5 font-semibold text-right">Accum. Depr.</th>
                  <th className="p-2.5 font-semibold text-right">Net Book Value</th>
                  <th className="p-2.5 font-semibold">Status</th>
                  <th className="p-2.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {fixedAssets.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-6 text-center text-[#7B8494]">
                      No store fixed assets registered yet (e.g. vaccine refrigerator, POS hardware, medicine racks).
                    </td>
                  </tr>
                ) : (
                  fixedAssets.map((a) => (
                    <tr key={a.id}>
                      <td className="p-2.5 font-mono font-semibold text-[#328CC6]">{a.assetCode}</td>
                      <td className="p-2.5 font-semibold">{a.name}</td>
                      <td className="p-2.5">{a.category}</td>
                      <td className="p-2.5">{formatDate(a.purchaseDate)}</td>
                      <td className="p-2.5 text-right">{formatCurrency(a.purchaseCost)}</td>
                      <td className="p-2.5 text-right">{formatCurrency(a.accumulatedDepreciation)}</td>
                      <td className="p-2.5 text-right font-bold text-[#299D50]">{formatCurrency(a.netBookValue)}</td>
                      <td className="p-2.5">
                        <Badge variant={a.status === 'active' ? 'success' : 'default'}>
                          {a.status.toUpperCase()}
                        </Badge>
                      </td>
                      <td className="p-2.5 text-right">
                        {a.status === 'active' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-[#D94B4B]"
                            onClick={async () => {
                              await disposeFixedAsset(a.id)
                              toast.success(`Disposed asset ${a.assetCode}`)
                            }}
                          >
                            Dispose
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {/* TAB 5: FISCAL YEARS */}
      {tab === 'fiscal' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setFyModalOpen(true)}>
              <CalendarRange className="h-3.5 w-3.5" />
              New Fiscal Year
            </Button>
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="p-2.5 font-semibold">Fiscal Year</th>
                  <th className="p-2.5 font-semibold">Period</th>
                  <th className="p-2.5 font-semibold">Status</th>
                  <th className="p-2.5 font-semibold text-right">Closing Assets</th>
                  <th className="p-2.5 font-semibold text-right">Closing Net Profit</th>
                  <th className="p-2.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {fiscalYears.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-[#7B8494]">
                      No fiscal year periods configured yet.
                    </td>
                  </tr>
                ) : (
                  fiscalYears.map((fy) => (
                    <tr key={fy.id}>
                      <td className="p-2.5 font-bold">{fy.name}</td>
                      <td className="p-2.5">
                        {fy.startDate} → {fy.endDate}
                      </td>
                      <td className="p-2.5">
                        <Badge variant={fy.status === 'open' ? 'primary' : 'success'}>
                          {fy.status.toUpperCase()}
                        </Badge>
                      </td>
                      <td className="p-2.5 text-right">
                        {fy.closingTotalAssets !== undefined ? formatCurrency(fy.closingTotalAssets) : '—'}
                      </td>
                      <td className="p-2.5 text-right font-semibold">
                        {fy.closingNetProfit !== undefined ? formatCurrency(fy.closingNetProfit) : '—'}
                      </td>
                      <td className="p-2.5 text-right">
                        {fy.status === 'open' ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={async () => {
                              const closed = await closeFiscalYear(fy.id)
                              toast.success(`Closed fiscal year ${closed.name}`)
                            }}
                          >
                            <Lock className="h-3 w-3" />
                            Close Fiscal Year
                          </Button>
                        ) : (
                          <span className="text-[11px] text-[#7B8494]">
                            Closed {fy.closedAt ? formatDateTime(fy.closedAt) : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {/* TAB 6: TRIAL BALANCE & SIMPLE BALANCE SHEET */}
      {tab === 'statements' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#328CC6]" />
                <h3 className="text-sm font-bold text-[#202B3C]">Manual Journal Trial Balance</h3>
              </div>
              <Badge variant={trialBalance.isBalanced ? 'success' : 'danger'}>
                {trialBalance.isBalanced ? 'BALANCED' : 'UNBALANCED'}
              </Badge>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="p-2 font-semibold">Account</th>
                  <th className="p-2 font-semibold text-right">Debit Balance</th>
                  <th className="p-2 font-semibold text-right">Credit Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {trialBalance.rows.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="p-4 text-center text-[#7B8494]">
                      No manual journal postings yet.
                    </td>
                  </tr>
                ) : (
                  trialBalance.rows.map((r) => (
                    <tr key={r.accountId}>
                      <td className="p-2">
                        <span className="font-mono text-[#328CC6] mr-1">{r.code}</span>
                        {r.name}
                      </td>
                      <td className="p-2 text-right">{r.debitBalance > 0 ? formatCurrency(r.debitBalance) : '—'}</td>
                      <td className="p-2 text-right">{r.creditBalance > 0 ? formatCurrency(r.creditBalance) : '—'}</td>
                    </tr>
                  ))
                )}
                <tr className="bg-[#F8FAFC] font-bold">
                  <td className="p-2">Total</td>
                  <td className="p-2 text-right">{formatCurrency(trialBalance.totalDebitBalances)}</td>
                  <td className="p-2 text-right">{formatCurrency(trialBalance.totalCreditBalances)}</td>
                </tr>
              </tbody>
            </table>
          </Card>

          <Card className="p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#202B3C]">Simple Store Balance Sheet (BDT)</h3>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  exportToCsv(
                    [
                      { Section: 'Assets', Item: 'Merchandise Inventory (TP Cost)', AmountBDT: balanceSheet.inventoryCostValue },
                      { Section: 'Assets', Item: 'Accounts Receivable (Customer Dues)', AmountBDT: balanceSheet.accountsReceivable },
                      { Section: 'Assets', Item: 'Fixed Assets (Net Book Value)', AmountBDT: balanceSheet.fixedAssetsNetBookValue },
                      { Section: 'Assets', Item: 'Cash & Bank Net Position', AmountBDT: balanceSheet.cashAndBankNet },
                      { Section: 'Assets', Item: 'TOTAL ASSETS', AmountBDT: balanceSheet.totalAssets },
                      { Section: 'Liabilities', Item: 'Accounts Payable (Supplier Dues)', AmountBDT: balanceSheet.accountsPayable },
                      { Section: 'Liabilities', Item: 'Net VAT Payable', AmountBDT: balanceSheet.vatPayable },
                      { Section: 'Liabilities', Item: 'TOTAL LIABILITIES', AmountBDT: balanceSheet.totalLiabilities },
                      { Section: 'Equity', Item: 'Owner Equity & Retained Earnings', AmountBDT: balanceSheet.impliedOwnerEquity },
                      { Section: 'Equity', Item: 'TOTAL LIABILITIES & EQUITY', AmountBDT: balanceSheet.totalLiabilitiesAndEquity },
                    ],
                    'pharmacy-balance-sheet.csv'
                  )
                }
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
            </div>
            <div className="space-y-1.5">
              <div className="font-bold text-[#328CC6] border-b border-[#E5EAF0] pb-1">ASSETS</div>
              <div className="flex justify-between"><span>Merchandise Inventory (Batch TP Cost)</span><strong>{formatCurrency(balanceSheet.inventoryCostValue)}</strong></div>
              <div className="flex justify-between"><span>Accounts Receivable (Customer Dues)</span><strong>{formatCurrency(balanceSheet.accountsReceivable)}</strong></div>
              <div className="flex justify-between"><span>Fixed Assets (Net Book Value)</span><strong>{formatCurrency(balanceSheet.fixedAssetsNetBookValue)}</strong></div>
              <div className="flex justify-between"><span>Cash &amp; Bank Net Position</span><strong>{formatCurrency(balanceSheet.cashAndBankNet)}</strong></div>
              <div className="flex justify-between bg-[#EBF5FB] px-2 py-1.5 rounded font-extrabold">
                <span>TOTAL ASSETS</span>
                <span>{formatCurrency(balanceSheet.totalAssets)}</span>
              </div>

              <div className="font-bold text-[#D94B4B] border-b border-[#E5EAF0] pb-1 pt-2">LIABILITIES &amp; EQUITY</div>
              <div className="flex justify-between"><span>Accounts Payable (Supplier Dues)</span><strong>{formatCurrency(balanceSheet.accountsPayable)}</strong></div>
              <div className="flex justify-between"><span>VAT Payable (Tax Liability)</span><strong>{formatCurrency(balanceSheet.vatPayable)}</strong></div>
              <div className="flex justify-between"><span>Owner Equity &amp; Retained Earnings</span><strong>{formatCurrency(balanceSheet.impliedOwnerEquity)}</strong></div>
              <div className="flex justify-between bg-[#E9F7EE] px-2 py-1.5 rounded font-extrabold text-[#299D50]">
                <span>TOTAL LIABILITIES &amp; EQUITY</span>
                <span>{formatCurrency(balanceSheet.totalLiabilitiesAndEquity)}</span>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Manual Journal Modal */}
      <Modal
        open={journalModalOpen}
        onOpenChange={setJournalModalOpen}
        title="Post Double-Entry Manual Journal"
        description="Total Debits must strictly equal Total Credits before posting."
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setJournalModalOpen(false)}>Cancel</Button>
            <Button onClick={handlePostJournal} disabled={!journalPreviewTotals.balanced}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              Post Balanced Journal
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Entry Date *</Label>
              <Input type="date" value={jDate} onChange={(e) => setJDate(e.target.value)} />
            </div>
            <div className="col-span-2">
              <Label>Description *</Label>
              <Input value={jDesc} onChange={(e) => setJDesc(e.target.value)} placeholder="e.g. Owner capital injection to cash drawer" />
            </div>
          </div>
          <div>
            <Label>Reference # (optional)</Label>
            <Input value={jRef} onChange={(e) => setJRef(e.target.value)} placeholder="Voucher or bank slip #" />
          </div>
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <Label className="mb-0">Journal Lines *</Label>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setJLines((prev) => [
                    ...prev,
                    { accountId: accounts[0]?.id || '', debit: '0', credit: '0', memo: '' },
                  ])
                }
              >
                <Plus className="h-3 w-3" />
                Add Line
              </Button>
            </div>
            {jLines.map((l, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-5">
                  <Select
                    value={l.accountId}
                    onChange={(e) =>
                      setJLines((prev) => prev.map((x, i) => (i === idx ? { ...x, accountId: e.target.value } : x)))
                    }
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-3">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Debit"
                    value={l.debit}
                    onChange={(e) =>
                      setJLines((prev) => prev.map((x, i) => (i === idx ? { ...x, debit: e.target.value } : x)))
                    }
                  />
                </div>
                <div className="col-span-3">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Credit"
                    value={l.credit}
                    onChange={(e) =>
                      setJLines((prev) => prev.map((x, i) => (i === idx ? { ...x, credit: e.target.value } : x)))
                    }
                  />
                </div>
                <div className="col-span-1 text-right">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-[#D94B4B]"
                    disabled={jLines.length <= 2}
                    onClick={() => setJLines((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
          <div className="rounded border border-[#E5EAF0] bg-[#F8FAFC] p-2.5 flex justify-between items-center">
            <div>
              Debit: <strong>{formatCurrency(journalPreviewTotals.dr)}</strong> | Credit:{' '}
              <strong>{formatCurrency(journalPreviewTotals.cr)}</strong>
            </div>
            <Badge variant={journalPreviewTotals.balanced ? 'success' : 'danger'}>
              {journalPreviewTotals.balanced ? 'Balanced' : 'Unbalanced'}
            </Badge>
          </div>
        </div>
      </Modal>

      {/* Add Account Modal */}
      <Modal
        open={accModalOpen}
        onOpenChange={setAccModalOpen}
        title="Add Chart of Accounts Entry"
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAccModalOpen(false)}>Cancel</Button>
            <Button
              onClick={async () => {
                try {
                  await saveAccount({ code: accCode, name: accName, type: accType, description: accDesc })
                  toast.success(`Added account ${accCode} — ${accName}`)
                  setAccCode('')
                  setAccName('')
                  setAccDesc('')
                  setAccModalOpen(false)
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Failed to save account')
                }
              }}
            >
              Save Account
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Account Code *</Label><Input value={accCode} onChange={(e) => setAccCode(e.target.value)} placeholder="e.g. 1050" /></div>
            <div>
              <Label>Type *</Label>
              <Select value={accType} onChange={(e) => setAccType(e.target.value as AccountType)}>
                <option value="asset">Asset</option>
                <option value="liability">Liability</option>
                <option value="equity">Equity</option>
                <option value="income">Income</option>
                <option value="expense">Expense</option>
              </Select>
            </div>
          </div>
          <div><Label>Account Name *</Label><Input value={accName} onChange={(e) => setAccName(e.target.value)} placeholder="e.g. Petty Cash Box" /></div>
          <div><Label>Description</Label><Input value={accDesc} onChange={(e) => setAccDesc(e.target.value)} /></div>
        </div>
      </Modal>

      {/* Register Fixed Asset Modal */}
      <Modal
        open={assetModalOpen}
        onOpenChange={setAssetModalOpen}
        title="Register Fixed Asset"
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAssetModalOpen(false)}>Cancel</Button>
            <Button
              onClick={async () => {
                try {
                  await saveFixedAsset({
                    name: assetName,
                    category: assetCategory,
                    purchaseDate: assetDate,
                    purchaseCost: Number(assetCost) || 0,
                    accumulatedDepreciation: Number(assetDep) || 0,
                  })
                  toast.success(`Registered asset "${assetName}"`)
                  setAssetName('')
                  setAssetCost('')
                  setAssetDep('0')
                  setAssetModalOpen(false)
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Failed to save asset')
                }
              }}
            >
              Save Asset
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div><Label>Asset Name *</Label><Input value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="e.g. Medical Vaccine Refrigerator" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Category</Label><Input value={assetCategory} onChange={(e) => setAssetCategory(e.target.value)} /></div>
            <div><Label>Purchase Date</Label><Input type="date" value={assetDate} onChange={(e) => setAssetDate(e.target.value)} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Purchase Cost (BDT) *</Label><Input type="number" min="0" value={assetCost} onChange={(e) => setAssetCost(e.target.value)} /></div>
            <div><Label>Accum. Depreciation</Label><Input type="number" min="0" value={assetDep} onChange={(e) => setAssetDep(e.target.value)} /></div>
          </div>
        </div>
      </Modal>

      {/* New Fiscal Year Modal */}
      <Modal
        open={fyModalOpen}
        onOpenChange={setFyModalOpen}
        title="Create Fiscal Year Period"
        maxWidthClass="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFyModalOpen(false)}>Cancel</Button>
            <Button
              onClick={async () => {
                try {
                  await createFiscalYear({ name: fyName, startDate: fyStart, endDate: fyEnd })
                  toast.success(`Created fiscal year ${fyName}`)
                  setFyModalOpen(false)
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Failed to create fiscal year')
                }
              }}
            >
              Create
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div><Label>Fiscal Year Name *</Label><Input value={fyName} onChange={(e) => setFyName(e.target.value)} /></div>
          <div><Label>Start Date *</Label><Input type="date" value={fyStart} onChange={(e) => setFyStart(e.target.value)} /></div>
          <div><Label>End Date *</Label><Input type="date" value={fyEnd} onChange={(e) => setFyEnd(e.target.value)} /></div>
        </div>
      </Modal>
    </div>
  )
}
