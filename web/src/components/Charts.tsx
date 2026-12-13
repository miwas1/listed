import { useMemo } from 'react'
import EChart, { useChartPalette } from './EChart'
import type { Point } from '../api/client'
import { day, int, pct, signedPct, usd } from '../api/format'

export type Metric = 'buyers' | 'mix' | 'volume' | 'price' | 'repeat' | 'exits'
export const METRICS: { id: Metric; label: string }[] = [
  { id: 'buyers', label: 'Buying wallets' },
  { id: 'mix', label: 'Who is buying' },
  { id: 'volume', label: 'Dollars traded' },
  { id: 'price', label: 'Price' },
  { id: 'repeat', label: 'Came back next day' },
  { id: 'exits', label: 'Earlier buyers who sold' },
]

/* eslint-disable @typescript-eslint/no-explicit-any */
export function metricRows(points: Point[], metric: Metric) {
  const rows = points.map((p) => {
    if (metric === 'buyers') return { p, a: p.before, b: p.after, d: p.delta }
    if (metric === 'volume') {
      const a = p.volume_before === null ? null : Number(p.volume_before), b = p.volume_after === null ? null : Number(p.volume_after)
      return { p, a, b, d: a === null || b === null ? null : b - a }
    }
    if (metric === 'mix') return { p, a: null, b: null, d: p.after > 0 ? p.appeared / p.after : null }
    if (metric === 'price') return { p, a: null, b: p.price_change, d: p.price_change }
    if (metric === 'exits') return { p, a: null, b: p.exit_ratio ?? null, d: p.exit_ratio ?? null }
    return { p, a: null, b: p.repeat_ratio, d: p.repeat_ratio }
  })
  const have = rows.filter((r) => r.d !== null) as { p: Point; a: number | null; b: number | null; d: number }[]
  have.sort((x, y) => x.d - y.d || (x.p.mint < y.p.mint ? -1 : 1))
  return { have, missing: rows.length - have.length }
}

export function DotPlot({ points, metric, log, onPick }: { points: Point[]; metric: Metric; log: boolean; onPick: (id: string) => void }) {
  const { C, baseText, theme } = useChartPalette()
  const { have } = useMemo(() => metricRows(points, metric), [points, metric])
  const pair = metric === 'buyers' || metric === 'volume'
  const tr = (v: number) => (pair && log ? Math.log1p(Math.max(v, 0)) : v)
  const inv = (v: number) => (pair && log ? Math.expm1(v) : v)
  const fmt = (v: number) =>
    metric === 'volume' ? usd(v) : metric === 'buyers' ? int(Math.round(v)) : metric === 'price' ? signedPct(v) : pct(v)
  const names = have.map((r, i) => `${r.p.symbol.toUpperCase().slice(0, 10)}\u200b${'\u200b'.repeat(i % 3)}`)
  const leftColor = theme === 'dark' ? '#7c6fa0' : '#b9aed0'
  const option = useMemo(() => {
    const series: any[] = []
    if (pair) {
      series.push({
        type: 'custom', name: 'change', silent: true, z: 1,
        renderItem: (_: any, api: any) => {
          const a = api.coord([api.value(0), api.value(2)]), b = api.coord([api.value(1), api.value(2)])
          return {
            type: 'line',
            shape: { x1: a[0], y1: a[1], x2: b[0], y2: b[1] },
            style: { stroke: api.value(1) >= api.value(0) ? C.green : C.violet, lineWidth: 2.5, opacity: 0.6 },
          }
        },
        data: have.map((r, i) => [tr(r.a!), tr(r.b!), i]), encode: { x: [0, 1], y: 2 },
      })
      series.push({
        type: 'scatter', name: 'Day before', symbol: 'diamond', symbolSize: 10, cursor: 'pointer',
        itemStyle: { color: C.violet, borderColor: C.surface, borderWidth: 1.5 }, z: 2,
        data: have.map((r, i) => [tr(r.a!), i]),
      })
      series.push({
        type: 'scatter', name: 'Day after', symbol: 'circle', symbolSize: 11, cursor: 'pointer',
        itemStyle: { color: C.green, borderColor: C.surface, borderWidth: 1.5 }, z: 3,
        data: have.map((r, i) => [tr(r.b!), i]),
      })
    } else if (metric === 'mix') {
      const shares = have.map((r) => {
        const stayed = Math.max(0, r.p.after - r.p.appeared)
        const left = Math.max(0, r.p.before - stayed)
        const fresh = Math.max(0, r.p.appeared)
        const tot = Math.max(1, left + stayed + fresh)
        return { left: left / tot, stayed: stayed / tot, fresh: fresh / tot }
      })
      series.push(
        {
          type: 'bar', name: 'Left (day before only)', stack: 'mix', barMaxWidth: 14, cursor: 'pointer', z: 2,
          itemStyle: { color: leftColor, borderRadius: [3, 0, 0, 3] },
          data: shares.map((x, i) => [x.left, i]),
        },
        {
          type: 'bar', name: 'Stayed (both days)', stack: 'mix', barMaxWidth: 14, cursor: 'pointer', z: 2,
          itemStyle: { color: C.ink },
          data: shares.map((x, i) => [x.stayed, i]),
        },
        {
          type: 'bar', name: 'New (day after only)', stack: 'mix', barMaxWidth: 14, cursor: 'pointer', z: 2,
          itemStyle: { color: C.green, borderRadius: [0, 3, 3, 0] },
          data: shares.map((x, i) => [x.fresh, i]),
        },
      )
    } else {
      series.push({
        type: 'bar', name: metric, barMaxWidth: 13, cursor: 'pointer', z: 2,
        data: have.map((r, i) => ({
          value: [r.d, i],
          itemStyle: {
            color: metric === 'repeat' ? C.accent : metric === 'exits' ? C.amber : r.d >= 0 ? C.green : C.violet,
            borderRadius: r.d >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4],
          },
        })),
      })
    }
    return {
      animation: false, textStyle: baseText,
      grid: { left: 96, right: 24, top: 12, bottom: 38 },
      tooltip: {
        trigger: 'item', confine: true,
        backgroundColor: C.tooltipBg, borderColor: C.tooltipBorder, borderWidth: 1, padding: [10, 14],
        textStyle: { color: C.tooltipText, fontSize: 12.5 },
        extraCssText: 'border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,0.22);',
        formatter: (q: any) => {
          const r = have[q.dataIndex]
          if (!r) return ''
          const head = `<div style="font-weight:700;margin-bottom:4px">${escapeHtml(r.p.name)} <span style="opacity:.7">${escapeHtml(r.p.symbol.toUpperCase())}</span></div>`
          if (pair) {
            const dStr = metric === 'buyers' ? (r.d > 0 ? `+${int(r.d)}` : r.d < 0 ? `−${int(Math.abs(r.d))}` : '0') : usd(r.d)
            return head + `Day before: <b>${fmt(r.a!)}</b><br/>Day after: <b>${fmt(r.b!)}</b><br/>Change: <b>${dStr}</b><div style="margin-top:5px;opacity:.7;font-size:11.5px">Click row to trace transactions →</div>`
          }
          if (metric === 'mix') {
            const st = Math.max(0, r.p.after - r.p.appeared)
            const lf = Math.max(0, r.p.before - st)
            return head + `Left (day before only): <b>${int(lf)}</b><br/>Stayed (both days): <b>${int(st)}</b><br/>New (day after only): <b>${int(r.p.appeared)}</b><br/><b>${pct(r.d, 1)}</b> of day-after buyers were new<div style="margin-top:5px;opacity:.7;font-size:11.5px">Click row to trace transactions →</div>`
          }
          if (metric === 'price') return head + `Price, the hour before the listing against a day later: <b>${signedPct(r.d)}</b>`
          if (metric === 'exits') return head + `<b>${int(r.p.pre_buyers_exited)}</b> of <b>${int(r.p.before)}</b> day-before buyers sold on listing day (<b>${pct(r.d, 1)}</b>)`
          return head + `<b>${int(r.p.returned)}</b> of <b>${int(r.p.appeared)}</b> new listing-day buyers bought again the next day (<b>${pct(r.d, 1)}</b>)`
        },
      },
      xAxis: {
        type: 'value',
        axisLabel: { color: C.muted, formatter: (v: number) => fmt(inv(v)), hideOverlap: true },
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: C.rule, type: 'dashed' } },
        min: pair && log ? 0 : metric === 'mix' || metric === 'repeat' || metric === 'exits' ? 0 : undefined,
        max: metric === 'mix' ? 1 : undefined,
        name: pair && log ? 'Log scale' : metric === 'mix' ? 'Share of wallets' : '',
        nameTextStyle: { color: C.muted, fontSize: 11.5 },
        nameLocation: 'middle', nameGap: 25,
      },
      yAxis: {
        type: 'category', data: names,
        axisLabel: { fontSize: 11.5, fontWeight: 600, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: C.ink, width: 80, overflow: 'truncate' },
        axisTick: { show: false },
        axisLine: { lineStyle: { color: C.rule } },
      },
      series,
    }
  }, [have, metric, log, C, baseText, leftColor]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!have.length) return <p className="muted">No token has this measure available in the current sample.</p>
  return (
    <EChart option={option} height={Math.max(170, have.length * 22 + 64)} onPick={(q) => have[q.dataIndex] && onPick(have[q.dataIndex].p.event_id)}
      label={`${metric} for ${have.length} tokens, day before and day after the listing. A table of the same values follows.`} />
  )
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

export function EventChart({
  series, t0, candles, height = 300, mode = 'buyers',
}: {
  series: { start: number; buyers: (number | null)[]; usd?: (string | null)[]; window_states: string[] }
  t0: number; candles?: [number, string, boolean][]; height?: number; mode?: 'buyers' | 'usd'
}) {
  const { C, baseText } = useChartPalette()
  const option = useMemo(() => {
    const hours = series.buyers.map((_, i) => i - 48)
    const vals = mode === 'usd'
      ? (series.usd ?? []).map((x) => (x === null || x === undefined ? null : Number(x)))
      : series.buyers
    const price = new Map<number, number>()
    for (const c of candles ?? []) if (!c[2]) price.set(Math.floor((c[0] - series.start) / 3600), Number(c[1]))
    const hasPrice = price.size > 3
    return {
      animation: false, textStyle: baseText,
      grid: { left: mode === 'usd' ? 62 : 48, right: hasPrice ? 60 : 18, top: 52, bottom: 44 },
      tooltip: {
        trigger: 'axis', confine: true,
        axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(148,163,184,0.12)' } },
        backgroundColor: C.tooltipBg, borderColor: C.tooltipBorder, borderWidth: 1, padding: [10, 14],
        textStyle: { color: C.tooltipText, fontSize: 12.5 },
        extraCssText: 'border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,0.22);',
        formatter: (ps: any[]) => {
          const i = ps[0].dataIndex, h = hours[i]
          const v = vals[i]
          const b = series.buyers[i]
          const pVal = price.get(i)
          const pLine = pVal !== undefined ? `<br/>Pool close: <b>$${pVal < 1 ? pVal.toPrecision(4) : pVal.toFixed(2)}</b>` : ''
          const head = `<div style="font-weight:700;margin-bottom:3px">Hour ${h >= 0 ? '+' + h : h} from the listing</div>`
          if (v === null || v === undefined) return head + 'No data for this hour' + pLine
          if (mode === 'usd') {
            return head + `<b>${usd(v)}</b> traded` + (b !== null ? `<br/>${int(b)} buying wallets` : '') + pLine
          }
          return head + `<b>${int(v)}</b> buying wallets` + pLine
        },
      },
      xAxis: {
        type: 'category', data: hours, name: 'Hours from listing', nameLocation: 'middle', nameGap: 28,
        nameTextStyle: { color: C.muted, fontSize: 11.5 },
        axisLine: { lineStyle: { color: C.rule } },
        axisLabel: { color: C.muted, interval: 11, hideOverlap: true, formatter: (v: string) => (Number(v) > 0 ? '+' + v : v) },
        axisTick: { alignWithLabel: true, lineStyle: { color: C.rule } },
      },
      yAxis: [{
        type: 'value', name: mode === 'usd' ? 'dollars traded per hour' : 'buying wallets per hour', nameGap: 10, nameTextStyle: { align: 'left', color: C.muted, fontSize: 11 },
        minInterval: mode === 'usd' ? undefined : 1,
        axisLabel: { color: C.muted, formatter: (v: number) => (mode === 'usd' ? usd(v) : int(v)) },
        splitLine: { lineStyle: { color: C.rule, type: 'dashed' } },
      }, ...(hasPrice ? [{
        type: 'value', name: 'price (USD)', nameGap: 10, nameTextStyle: { color: C.muted, fontSize: 11 },
        scale: true, splitLine: { show: false },
        axisLabel: { color: C.muted, formatter: (v: number) => (v < 1 ? v.toPrecision(3) : v.toFixed(2)) },
      }] : [])],
      series: [{
        type: 'bar', name: mode === 'usd' ? 'volume' : 'buyers', barCategoryGap: '18%',
        data: vals.map((v, i) => ({
          value: v,
          itemStyle: { color: i < 48 ? C.violet : C.green, borderRadius: [3, 3, 0, 0] },
        })),
        markLine: {
          silent: true, symbol: ['none', 'none'],
          lineStyle: { color: C.ink, width: 2, type: 'solid' },
          label: {
            formatter: 'Listed here', color: C.badgeText, backgroundColor: C.badgeBg,
            padding: [2, 7], borderRadius: 5, fontWeight: 700, fontSize: 10.5, distance: 22,
          },
          data: [{ xAxis: 47.5 }],
        },
        markArea: {
          silent: true, itemStyle: { color: C.markArea },
          data: series.window_states.map((s, k) => (s === 'complete' ? null : [{ xAxis: k * 24, name: gap(s) }, { xAxis: k * 24 + 23 }])).filter(Boolean),
          label: { color: C.muted, fontSize: 11, fontWeight: 600, position: 'insideTop', distance: 6 },
        },
      }, ...(hasPrice ? [{
        type: 'line', name: 'price', yAxisIndex: 1, showSymbol: false, connectNulls: false, smooth: 0.15,
        lineStyle: { color: C.amber, width: 2 }, itemStyle: { color: C.amber },
        data: hours.map((_, i) => price.get(i) ?? null),
      }] : [])],
    }
  }, [series, candles, mode, C, baseText])
  return <EChart option={option} height={height} label={`${mode === 'usd' ? 'Dollars traded' : 'Buying wallets'} per hour from 48 hours before to 48 hours after the listing at ${new Date(t0 * 1000).toISOString()}`} />
}

const gap = (s: string) => ({ capped: 'too many trades', pending: 'not finished yet', empty_review: 'no trades', not_collected: 'not collected', error: 'failed checks', unavailable: 'unavailable', expired: 'being refreshed' }[s] ?? s)

export function EventCurveChart({
  curve, indexed = true, height = 270,
}: {
  curve: { hours: { hour: number; n: number; median: number | null; p25: number | null; p75: number | null; idx_n: number; idx_median: number | null; idx_p25: number | null; idx_p75: number | null }[] }
  indexed?: boolean; height?: number
}) {
  const { C, baseText, theme } = useChartPalette()
  const option = useMemo(() => {
    const hrs = curve.hours
    const labels = hrs.map((h) => h.hour)
    const med = hrs.map((h) => (indexed ? h.idx_median : h.median))
    const low = hrs.map((h) => (indexed ? h.idx_p25 : h.p25))
    const span = hrs.map((h) => {
      const lo = indexed ? h.idx_p25 : h.p25
      const hi = indexed ? h.idx_p75 : h.p75
      return lo !== null && hi !== null ? Math.max(0, hi - lo) : null
    })
    const bandColor = theme === 'dark' ? 'rgba(123, 227, 204, 0.20)' : 'rgba(23, 94, 84, 0.14)'
    return {
      animation: false, textStyle: baseText,
      grid: { left: 54, right: 20, top: 44, bottom: 44 },
      tooltip: {
        trigger: 'axis', confine: true,
        backgroundColor: C.tooltipBg, borderColor: C.tooltipBorder, borderWidth: 1, padding: [10, 14],
        textStyle: { color: C.tooltipText, fontSize: 12.5 },
        extraCssText: 'border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,0.22);',
        formatter: (ps: any[]) => {
          const idx = ps[0]?.dataIndex
          const h = hrs[idx]
          if (!h) return ''
          const tag = h.hour >= 0 ? `+${h.hour}h` : `${h.hour}h`
          if (indexed) {
            if (h.idx_median === null) return `<b>Hour ${tag}</b><br/>No data`
            return `<div style="font-weight:700;margin-bottom:3px">Hour ${tag} from the listing</div>` +
              `Typical token: <b>${h.idx_median.toFixed(2)}×</b> its normal hourly level<br/>` +
              `Middle half of tokens: ${h.idx_p25?.toFixed(2)}× to ${h.idx_p75?.toFixed(2)}×<br/>` +
              `<span style="opacity:.75">${int(h.idx_n)} tokens</span>`
          }
          if (h.median === null) return `<b>Hour ${tag}</b><br/>No data`
          return `<div style="font-weight:700;margin-bottom:3px">Hour ${tag} from the listing</div>` +
            `Typical token: <b>${h.median}</b> buying wallets<br/>` +
            `Middle half of tokens: ${h.p25} to ${h.p75}<br/>` +
            `<span style="opacity:.75">${int(h.n)} tokens</span>`
        },
      },
      xAxis: {
        type: 'category', data: labels, name: 'Hours from listing', nameLocation: 'middle', nameGap: 28,
        nameTextStyle: { color: C.muted, fontSize: 11.5 },
        axisLine: { lineStyle: { color: C.rule } },
        axisLabel: { color: C.muted, interval: 11, hideOverlap: true, formatter: (v: string) => (Number(v) > 0 ? '+' + v : v) },
        axisTick: { alignWithLabel: true, lineStyle: { color: C.rule } },
      },
      yAxis: {
        type: 'value',
        name: indexed ? 'times the normal hourly level' : 'buying wallets per hour',
        nameGap: 10, nameTextStyle: { align: 'left', color: C.muted, fontSize: 11 },
        axisLabel: { color: C.muted, formatter: (v: number) => (indexed ? `${v.toFixed(1)}×` : int(v)) },
        splitLine: { lineStyle: { color: C.rule, type: 'dashed' } },
      },
      series: [
        {
          type: 'line', name: 'p25', stack: 'iqr', symbol: 'none', silent: true, connectNulls: false,
          lineStyle: { opacity: 0 }, data: low,
        },
        {
          type: 'line', name: 'Middle half of tokens', stack: 'iqr', symbol: 'none', silent: true, connectNulls: false,
          lineStyle: { opacity: 0 }, areaStyle: { color: bandColor }, data: span,
        },
        {
          type: 'line', name: 'Typical token', showSymbol: false, connectNulls: false, smooth: 0.15, z: 4,
          lineStyle: { color: C.accent, width: 2.5 }, itemStyle: { color: C.accent },
          data: med,
          markLine: {
            silent: true, symbol: ['none', 'none'],
            data: [
              {
                xAxis: 47.5,
                lineStyle: { color: C.ink, width: 2, type: 'solid' },
                label: {
                  formatter: 'Listed here', color: C.badgeText, backgroundColor: C.badgeBg,
                  padding: [2, 7], borderRadius: 5, fontWeight: 700, fontSize: 10.5, distance: 14,
                },
              },
              ...(indexed ? [{
                yAxis: 1.0,
                lineStyle: { color: C.muted, width: 1.2, type: 'dashed' },
                label: { formatter: 'Baseline', position: 'insideEndTop', color: C.muted, fontSize: 10.5 },
              }] : []),
            ],
          },
        },
      ],
    }
  }, [curve, indexed, C, baseText, theme])
  return <EChart option={option} height={height} label={`Buying wallets per hour for the typical token (${indexed ? 'compared with its normal level' : 'actual counts'}) from 48 hours before to 48 hours after the listing`} />
}

export function RetentionCurveChart({ repeat, height = 220 }: { repeat: any; height?: number }) {
  const { C, baseText } = useChartPalette()
  const option = useMemo(() => {
    const stages = [
      { label: 'Day 1', med: 1.0, pool: 1.0, n: repeat?.tokens ?? 0, base: true },
      { label: 'Day 2', med: repeat?.median_rate ?? null, pool: repeat?.pooled?.rate ?? null, n: repeat?.tokens ?? 0, base: false },
      { label: 'Day 7', med: repeat?.d7?.median_rate ?? null, pool: repeat?.d7?.pooled?.rate ?? null, n: repeat?.d7?.tokens ?? 0, base: false },
      { label: 'Day 14', med: repeat?.d14?.median_rate ?? null, pool: repeat?.d14?.pooled?.rate ?? null, n: repeat?.d14?.tokens ?? 0, base: false },
    ]
    return {
      animation: false, textStyle: baseText,
      grid: { left: 48, right: 16, top: 20, bottom: 48 },
      tooltip: {
        trigger: 'axis', confine: true,
        axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(148,163,184,0.12)' } },
        backgroundColor: C.tooltipBg, borderColor: C.tooltipBorder, borderWidth: 1, padding: [10, 14],
        textStyle: { color: C.tooltipText, fontSize: 12.5 },
        extraCssText: 'border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,0.22);',
        formatter: (ps: any[]) => {
          const st = stages[ps[0]?.dataIndex]
          if (!st) return ''
          if (st.base) return '<b>Listing day</b><br/>All the wallets that bought on listing day without having bought the day before'
          if (!st.n) return `<b>${st.label}</b><br/>Not enough time has passed for any token`
          return `<b>${st.label}</b> (${int(st.n)} tokens)<br/>Typical token: <b>${pct(st.med, 1)}</b> came back<br/>All wallets together: <b>${pct(st.pool, 1)}</b>`
        },
      },
      xAxis: {
        type: 'category', data: stages.map((s) => s.label),
        axisLine: { lineStyle: { color: C.rule } }, axisTick: { show: false },
        axisLabel: { color: C.muted, fontSize: 11.5, interval: 0 },
      },
      yAxis: {
        type: 'value', min: 0, max: 1,
        axisLabel: { color: C.muted, formatter: (v: number) => pct(v, 0) },
        splitLine: { lineStyle: { color: C.rule, type: 'dashed' } },
      },
      series: [
        {
          type: 'bar', name: 'Typical token', barMaxWidth: 28,
          itemStyle: { color: C.accent, borderRadius: [4, 4, 0, 0] },
          data: stages.map((s) => ({ value: s.med, itemStyle: { color: s.base ? C.neutral : C.accent } })),
        },
        {
          type: 'bar', name: 'All wallets together', barMaxWidth: 28,
          itemStyle: { color: C.green, borderRadius: [4, 4, 0, 0] },
          data: stages.map((s) => ({ value: s.base ? null : s.pool })),
        },
      ],
    }
  }, [repeat, C, baseText])
  return <EChart option={option} height={height} label="Repeat buying rate across Day 1, Day 2, Day 7, and Day 14 horizons" />
}

export function HoldersChart({ series, t0, height = 210 }: { series: [number, number][]; t0: number; height?: number }) {
  const { C, baseText } = useChartPalette()
  const option = useMemo(() => {
    const labels = series.map(([ts]) => day(ts))
    let splitIdx = -1
    for (let i = 0; i < series.length; i++) {
      if (series[i][0] >= t0) { splitIdx = i; break }
    }
    return {
      animation: false, textStyle: baseText,
      grid: { left: 58, right: 18, top: 34, bottom: 34 },
      tooltip: {
        trigger: 'axis', confine: true,
        backgroundColor: C.tooltipBg, borderColor: C.tooltipBorder, borderWidth: 1, padding: [10, 14],
        textStyle: { color: C.tooltipText, fontSize: 12.5 },
        extraCssText: 'border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,0.22);',
        formatter: (ps: any[]) => {
          const row = series[ps[0]?.dataIndex]
          return row ? `<b>${day(row[0])}</b> (UTC)<br/>Holders: <b>${int(row[1])}</b>` : ''
        },
      },
      xAxis: {
        type: 'category', data: labels,
        axisLine: { lineStyle: { color: C.rule } }, axisTick: { show: false },
        axisLabel: { color: C.muted, fontSize: 11, hideOverlap: true },
      },
      yAxis: {
        type: 'value', scale: true,
        axisLabel: { color: C.muted, formatter: (v: number) => int(Math.round(v)) },
        splitLine: { lineStyle: { color: C.rule, type: 'dashed' } },
      },
      series: [{
        type: 'line', name: 'Holders', smooth: 0.15, symbolSize: 5,
        lineStyle: { color: C.green, width: 2.2 }, itemStyle: { color: C.green },
        data: series.map(([, cnt]) => cnt),
        ...(splitIdx >= 0 ? {
          markLine: {
            silent: true, symbol: ['none', 'none'],
            lineStyle: { color: C.ink, width: 1.5, type: 'dashed' },
            label: { formatter: 'Listed here', color: C.badgeText, backgroundColor: C.badgeBg, padding: [2, 6], borderRadius: 4, fontSize: 10 },
            data: [{ xAxis: Math.max(0, splitIdx - 0.5) }],
          },
        } : {}),
      }],
    }
  }, [series, t0, C, baseText])
  return <EChart option={option} height={height} label="Number of holders, day by day, around the CoinGecko listing" />
}

export function Histogram({ points }: { points: Point[] }) {
  const { C, baseText } = useChartPalette()
  const option = useMemo(() => {
    const d = points.map((p) => p.delta)
    const total = Math.max(1, d.length)
    const labels = ['< −1000', '−1000 to −301', '−300 to −101', '−100 to −31', '−30 to −11', '−10 to −4', '−3 to −1', '0', '+1 to +3', '+4 to +10', '+11 to +30', '+31 to +100', '+101 to +300', '+301 to +1000', '> +1000']
    const counts = labels.map(() => 0)
    for (const v of d) {
      let k = 7
      if (v > 0) k = 8 + [3, 10, 30, 100, 300, 1000, Infinity].findIndex((u) => v <= u)
      if (v < 0) k = v < -1000 ? 0 : v < -300 ? 1 : v < -100 ? 2 : v < -30 ? 3 : v < -10 ? 4 : v < -3 ? 5 : 6
      counts[k]++
    }
    return {
      animation: false, textStyle: baseText, grid: { left: 42, right: 16, top: 18, bottom: 78 },
      tooltip: {
        trigger: 'axis', confine: true,
        axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(148,163,184,0.12)' } },
        backgroundColor: C.tooltipBg, borderColor: C.tooltipBorder, borderWidth: 1, padding: [10, 14],
        textStyle: { color: C.tooltipText, fontSize: 12.5 },
        extraCssText: 'border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,0.22);',
        formatter: (ps: any[]) => {
          const cnt = ps[0].value as number
          return `<div style="font-weight:700;margin-bottom:3px">${ps[0].name}</div><b>${cnt}</b> token${cnt === 1 ? '' : 's'} (${pct(cnt / total, 1)} of the tokens)`
        },
      },
      xAxis: {
        type: 'category', data: labels,
        axisLine: { lineStyle: { color: C.rule } },
        axisTick: { show: false },
        axisLabel: { rotate: 38, fontSize: 11, color: C.muted, hideOverlap: true },
        name: 'change in buying wallets', nameTextStyle: { color: C.muted, fontSize: 11.5 }, nameLocation: 'middle', nameGap: 64,
      },
      yAxis: {
        type: 'value', minInterval: 1, axisLabel: { color: C.muted },
        splitLine: { lineStyle: { color: C.rule, type: 'dashed' } },
      },
      series: [{
        type: 'bar', barMaxWidth: 34,
        data: counts.map((v, i) => ({
          value: v,
          itemStyle: { color: i < 7 ? C.violet : i === 7 ? C.neutral : C.green, borderRadius: [4, 4, 0, 0] },
        })),
      }],
    }
  }, [points, C, baseText])
  return <EChart option={option} height={270} label="How many tokens gained or lost how many buying wallets" />
}
