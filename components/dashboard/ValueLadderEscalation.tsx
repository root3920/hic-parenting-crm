'use client'

import { useEffect, useState, useMemo, useCallback } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { KPICard } from '@/components/shared/KPICard'
import { KPICardGrid } from '@/components/motion/KPICardGrid'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
} from '@/components/ui/table'
import { AnimatedTableRow, rowVariants } from '@/components/motion/AnimatedTableRow'
import { EmptyState } from '@/components/shared/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDate } from '@/lib/utils'
import { cn } from '@/lib/utils'
import { TrendingUp, Users } from 'lucide-react'
import { motion } from 'framer-motion'

// ── Types ────────────────────────────────────────────────────────────
interface ProductBreakdown {
  product: string
  total: number
  converted: number
  pct: number
}

interface HTEscalated {
  name: string
  email: string
  trial_date: string
  ht_date: string
  ht_product: string
}

interface ValueLadderData {
  lt_buyers: number
  lt_to_trial: number
  lt_to_trial_pct: number
  avg_days_lt_to_trial: number | null
  breakdown_by_product: ProductBreakdown[]
  trials: number
  trials_to_ht: number
  trials_to_ht_pct: number
  ht_list: HTEscalated[]
}

// ── Date range helpers ───────────────────────────────────────────────
type DateMode = 'month' | '90d' | 'ytd' | 'custom'

const DATE_MODES: { label: string; value: DateMode }[] = [
  { label: 'Este mes', value: 'month' },
  { label: '90 dias', value: '90d' },
  { label: 'Ano actual', value: 'ytd' },
  { label: 'Personalizado', value: 'custom' },
]

function getRange(mode: DateMode): { from: string; to: string } {
  const now = new Date()
  const y = now.getFullYear()
  const pad = (n: number) => String(n).padStart(2, '0')
  const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

  if (mode === 'month') {
    const first = new Date(y, now.getMonth(), 1)
    const last = new Date(y, now.getMonth() + 1, 0)
    return { from: toISO(first), to: toISO(last) }
  }
  if (mode === '90d') {
    const ago = new Date(now)
    ago.setDate(ago.getDate() - 90)
    return { from: toISO(ago), to: toISO(now) }
  }
  // ytd
  return { from: `${y}-01-01`, to: `${y}-12-31` }
}

const chartVariants = {
  hidden: { opacity: 0, scale: 0.97 },
  visible: { opacity: 1, scale: 1, transition: { duration: 0.5, delay: 0.2, ease: 'easeOut' as const } },
}

// ── Component ────────────────────────────────────────────────────────
export function ValueLadderEscalation() {
  const [dateMode, setDateMode] = useState<DateMode>('ytd')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [data, setData] = useState<ValueLadderData | null>(null)
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)

  const { from, to } = useMemo(() => {
    if (dateMode === 'custom') {
      return {
        from: customFrom || `${new Date().getFullYear()}-01-01`,
        to: customTo || new Date().toISOString().slice(0, 10),
      }
    }
    return getRange(dateMode)
  }, [dateMode, customFrom, customTo])

  const fetchData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/dashboard/value-ladder?from=${from}&to=${to}`)
      if (!res.ok) throw new Error(await res.text())
      const json: ValueLadderData = await res.json()
      setData(json)
    } catch (err) {
      console.error('Value ladder fetch error:', err)
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [from, to])

  useEffect(() => { fetchData() }, [fetchData])

  return (
    <motion.div variants={chartVariants} initial="hidden" animate="visible">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-sm font-semibold">
              Escalamiento del Value Ladder
            </CardTitle>

            {/* Date range selector */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-lg border border-zinc-200 dark:border-zinc-700 overflow-hidden">
                {DATE_MODES.map((m) => (
                  <button
                    key={m.value}
                    onClick={() => setDateMode(m.value)}
                    className={cn(
                      'px-2.5 py-1.5 text-xs font-medium transition-colors border-r border-zinc-200 dark:border-zinc-700 last:border-r-0',
                      dateMode === m.value
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                        : 'bg-white dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-700'
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {dateMode === 'custom' && (
                <>
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="text-xs border border-zinc-200 dark:border-zinc-700 rounded-md px-2 py-1.5 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
                  />
                  <span className="text-xs text-zinc-400">&rarr;</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="text-xs border border-zinc-200 dark:border-zinc-700 rounded-md px-2 py-1.5 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
                  />
                </>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {loading ? (
            <div className="grid gap-4 grid-cols-1 md:grid-cols-2">
              <Skeleton className="h-32 rounded-lg" />
              <Skeleton className="h-32 rounded-lg" />
            </div>
          ) : !data ? (
            <EmptyState title="Sin datos" description="No se pudo cargar la informacion del value ladder." />
          ) : (
            <div className="space-y-4">
              <KPICardGrid className="grid gap-4 grid-cols-1 md:grid-cols-2">
                {/* ── Metric 1: LT → Trial ── */}
                <KPICard
                  title="% Low Ticket → Trial SPC"
                  value={`${data.lt_to_trial_pct ?? 0}%`}
                  subtitle={`${data.lt_to_trial} de ${data.lt_buyers} compradores · ~${data.avg_days_lt_to_trial ?? 0} dias promedio`}
                  icon={<TrendingUp className="h-4 w-4" />}
                />

                {/* ── Metric 2: Trial → HT (clickable) ── */}
                <div onClick={() => setModalOpen(true)} className="cursor-pointer">
                  <KPICard
                    title="Trial SPC → High Ticket"
                    value={`${data.trials_to_ht} escalados`}
                    subtitle={`${data.trials_to_ht_pct ?? 0}% · ${data.trials_to_ht} de ${data.trials} trials`}
                    icon={<Users className="h-4 w-4" />}
                  />
                </div>
              </KPICardGrid>

              {/* ── Breakdown by product ── */}
              {data.breakdown_by_product.length > 0 && (
                <div className="overflow-x-auto">
                  <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2 uppercase tracking-wide">
                    Desglose por primer producto Low Ticket
                  </p>
                  <Table>
                    <TableHeader>
                      <AnimatedTableRow variants={rowVariants} initial="hidden" animate="visible" custom={0}>
                        <TableHead>Producto</TableHead>
                        <TableHead className="text-right">Compradores</TableHead>
                        <TableHead className="text-right">Trials</TableHead>
                        <TableHead className="text-right">%</TableHead>
                      </AnimatedTableRow>
                    </TableHeader>
                    <TableBody>
                      {data.breakdown_by_product.map((row, i) => (
                        <AnimatedTableRow key={row.product} variants={rowVariants} initial="hidden" animate="visible" custom={i + 1}>
                          <TableCell className="text-sm max-w-64 truncate">{row.product}</TableCell>
                          <TableCell className="text-right text-sm">{row.total}</TableCell>
                          <TableCell className="text-right text-sm">{row.converted}</TableCell>
                          <TableCell className="text-right text-sm font-semibold">{row.pct}%</TableCell>
                        </AnimatedTableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── HT Escalated Modal ── */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Escalados a High Ticket</DialogTitle>
          </DialogHeader>

          {data?.ht_list.length === 0 ? (
            <EmptyState title="Sin escalados" description="No hay escalados en este periodo." />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <AnimatedTableRow variants={rowVariants} initial="hidden" animate="visible" custom={0}>
                    <TableHead>Nombre</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Fecha Trial</TableHead>
                    <TableHead>Fecha HT</TableHead>
                    <TableHead>Producto</TableHead>
                  </AnimatedTableRow>
                </TableHeader>
                <TableBody>
                  {data?.ht_list.map((row, i) => (
                    <AnimatedTableRow
                      key={row.email}
                      variants={rowVariants}
                      initial="hidden"
                      animate="visible"
                      custom={i + 1}
                      className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50 cursor-pointer"
                    >
                      <TableCell className="text-sm font-medium">{row.name}</TableCell>
                      <TableCell className="text-sm text-zinc-500">{row.email}</TableCell>
                      <TableCell className="text-xs text-zinc-500 whitespace-nowrap">{formatDate(row.trial_date)}</TableCell>
                      <TableCell className="text-xs text-zinc-500 whitespace-nowrap">{formatDate(row.ht_date)}</TableCell>
                      <TableCell className="text-sm max-w-48 truncate">{row.ht_product}</TableCell>
                    </AnimatedTableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </motion.div>
  )
}
