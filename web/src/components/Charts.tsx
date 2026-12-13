import { useMemo } from 'react'
import EChart, { C, baseText } from './EChart'
import type { Point } from '../api/client'
import { int, pct, signedPct, usd } from '../api/format'

export type Metric = 'buyers' | 'volume' | 'price' | 'repeat'
export const METRICS: { id: Metric; label: string }[] = [
  { id: 'buyers', label: 'Buying addresses' }, { id: 'volume', label: 'Gross volume' },
  { id: 'price', label: 'Price' }, { id: 'repeat', label: 'Repeat buying' }]

/* eslint-disable @typescript-eslint/no-explicit-any */
export function metricRows(points: Point[], metric: Metric) {
  const rows = points.map((p) => {
    if (metric === 'buyers') return { p, a: p.before, b: p.after, d: p.delta }
    if (metric === 'volume') {
      const a = p.volume_before === null ? null : Number(p.volume_before), b = p.volume_after === null ? null : Number(p.volume_after)
      return { p, a, b, d: a === null || b === null ? null : b - a }
    }
    if (metric === 'price') return { p, a: null, b: p.price_change, d: p.price_change }
    return { p, a: null, b: p.repeat_ratio, d: p.repeat_ratio }
  })
  const have = rows.filter((r) => r.d !== null) as { p: Point; a: number | null; b: number | null; d: number }[]
  have.sort((x, y) => x.d - y.d || (x.p.mint < y.p.mint ? -1 : 1))
  return { have, missing: rows.length - have.length }
}

export function DotPlot({ points, metric, log, onPick }: { points: Point[]; metric: Metric; log: boolean; onPick: (id: string) => void }) {
  const { have } = useMemo(() => metricRows(points, metric), [points, metric])
  const pair = metric === 'buyers' || metric === 'volume'
  const tr = (v: number) => (pair && log ? Math.log1p(Math.max(v, 0)) : v)
  const inv = (v: number) => (pair && log ? Math.expm1(v) : v)
  const fmt = (v: number) => (metric === 'volume' ? usd(v) : metric === 'buyers' ? int(Math.round(v)) : metric === 'price' ? signedPct(v) : pct(v))
  const names = have.map((r, i) => `${r.p.symbol.toUpperCase().slice(0, 10)}​${'​'.repeat(i % 3)}`)
  const option = useMemo(() => {
    const series: any[] = []
    if (pair) {
      series.push({
        type: 'custom', name: 'change', silent: true, z: 1,
        renderItem: (_: any, api: any) => {
          const a = api.coord([api.value(0), api.value(2)]), b = api.coord([api.value(1), api.value(2)])
          return { type: 'line', shape: { x1: a[0], y1: a[1], x2: b[0], y2: b[1] }, style: { stroke: api.value(1) >= api.value(0) ? C.green : C.violet, lineWidth: 2, opacity: 0.55 } }
        },
        data: have.map((r, i) => [tr(r.a!), tr(r.b!), i]), encode: { x: [0, 1], y: 2 },
      })
      series.push({ type: 'scatter', name: 'Day before', symbol: 'diamond', symbolSize: 10, itemStyle: { color: C.violet }, z: 2, data: have.map((r, i) => [tr(r.a!), i]) })
      series.push({ type: 'scatter', name: 'Day after', symbol: 'circle', symbolSize: 11, itemStyle: { color: C.green }, z: 3, data: have.map((r, i) => [tr(r.b!), i]) })
    } else {
      series.push({
        type: 'bar', name: metric, barMaxWidth: 12, z: 2,
        data: have.map((r, i) => ({ value: [r.d, i], itemStyle: { color: metric === 'repeat' ? C.ink : r.d >= 0 ? C.green : C.violet } })),
      })
    }
    return {
      animation: false, textStyle: baseText,
      grid: { left: 96, right: 28, top: 10, bottom: 36 },
      tooltip: {
        trigger: 'item', confine: true,
        formatter: (q: any) => {
          const r = have[q.dataIndex]
          if (!r) return ''
          const head = `<b>${escapeHtml(r.p.name)}</b> (${escapeHtml(r.p.symbol.toUpperCase())})<br/>`
          if (pair) return head + `Day before: ${fmt(r.a!)}<br/>Day after: ${fmt(r.b!)}<br/>Click to trace this token`
          if (metric === 'price') return head + `Median trade price, last hour before vs hour 23 to 24 after: ${signedPct(r.d)}`
          return head + `${int(r.p.returned)} of ${int(r.p.appeared)} new day-one addresses bought again on day two (${pct(r.d)})`
        },
      },
      xAxis: {
        type: 'value', axisLabel: { formatter: (v: number) => fmt(inv(v)), hideOverlap: true }, splitLine: { lineStyle: { color: C.rule } },
        min: pair && log ? 0 : undefined, name: pair && log ? 'log scale, raw units on ticks' : '', nameLocation: 'middle', nameGap: 24,
      },
      yAxis: { type: 'category', data: names, axisLabel: { fontSize: 11, color: C.ink }, axisTick: { show: false }, axisLine: { lineStyle: { color: C.rule } } },
      series,
    }
  }, [have, metric, log]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!have.length) return <p className="muted">No token has this measure available in the current sample.</p>
  return (
    <EChart option={option} height={Math.max(160, have.length * 20 + 60)} onPick={(q) => have[q.dataIndex] && onPick(have[q.dataIndex].p.event_id)}
      label={`${metric} for ${have.length} tokens, day before and day after activation. A table of the same values follows.`} />
  )
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

export function EventChart({ series, t0, candles, height = 300 }: { series: { start: number; buyers: (number | null)[]; window_states: string[] }; t0: number; candles?: [number, string, boolean][]; height?: number }) {
  const option = useMemo(() => {
    const hours = series.buyers.map((_, i) => i - 48)
    const price = new Map<number, number>()
    for (const c of candles ?? []) if (!c[2]) price.set(Math.floor((c[0] - series.start) / 3600), Number(c[1]))
    const hasPrice = price.size > 3
    return {
      animation: false, textStyle: baseText,
      grid: { left: 46, right: hasPrice ? 58 : 16, top: 26, bottom: 44 },
      tooltip: {
        trigger: 'axis', confine: true,
        formatter: (ps: any[]) => {
          const i = ps[0].dataIndex, h = hours[i]
          const v = series.buyers[i]
          return `Hour ${h >= 0 ? '+' + h : h} relative to activation<br/>${v === null ? 'No complete data for this hour' : `${v} distinct buying addresses`}`
        },
      },
      xAxis: { type: 'category', data: hours, name: 'hours relative to CoinGecko activation', nameLocation: 'middle', nameGap: 28,
        axisLabel: { interval: 11, formatter: (v: string) => (Number(v) > 0 ? '+' + v : v) }, axisTick: { alignWithLabel: true } },
      yAxis: [{ type: 'value', name: 'buying addresses / hour', nameTextStyle: { align: 'left' }, minInterval: 1, splitLine: { lineStyle: { color: C.rule } } },
        ...(hasPrice ? [{ type: 'value', name: 'price (USD)', scale: true, splitLine: { show: false }, axisLabel: { formatter: (v: number) => (v < 1 ? v.toPrecision(3) : v.toFixed(2)) } }] : [])],
      series: [{
        type: 'bar', name: 'buyers', barCategoryGap: '12%',
        data: series.buyers.map((v, i) => ({ value: v, itemStyle: { color: i < 48 ? C.violet : C.green } })),
        markLine: { silent: true, symbol: 'none', lineStyle: { color: C.ink, width: 2, type: 'solid' },
          label: { formatter: 'activation', color: C.ink, fontWeight: 'bold' }, data: [{ xAxis: 47.5 }] },
        markArea: { silent: true, itemStyle: { color: 'rgba(120,120,120,0.10)' },
          data: series.window_states.map((s, k) => (s === 'complete' ? null : [{ xAxis: k * 24, name: gap(s) }, { xAxis: k * 24 + 23 }])).filter(Boolean),
          label: { color: C.muted, fontSize: 11 } },
      }, ...(hasPrice ? [{ type: 'line', name: 'price', yAxisIndex: 1, showSymbol: false, connectNulls: false, lineStyle: { color: C.amber, width: 1.5 }, itemStyle: { color: C.amber },
        data: hours.map((_, i) => price.get(i) ?? null) }] : [])],
    }
  }, [series, candles])
  return <EChart option={option} height={height} label={`Distinct buying addresses per hour from 48 hours before to 48 hours after activation at ${new Date(t0 * 1000).toISOString()}`} />
}

const gap = (s: string) => ({ capped: 'page cap', pending: 'pending', empty_review: 'no trades', not_collected: 'not collected', error: 'failed', unavailable: 'unavailable', expired: 'expired' }[s] ?? s)

export function Histogram({ points }: { points: Point[] }) {
  const option = useMemo(() => {
    const d = points.map((p) => p.delta)
    const labels = ['< −1000', '−1000 to −301', '−300 to −101', '−100 to −31', '−30 to −11', '−10 to −4', '−3 to −1', '0', '+1 to +3', '+4 to +10', '+11 to +30', '+31 to +100', '+101 to +300', '+301 to +1000', '> +1000']
    const counts = labels.map(() => 0)
    for (const v of d) {
      let k = 7
      if (v > 0) k = 8 + [3, 10, 30, 100, 300, 1000, Infinity].findIndex((u) => v <= u)
      if (v < 0) k = v < -1000 ? 0 : v < -300 ? 1 : v < -100 ? 2 : v < -30 ? 3 : v < -10 ? 4 : v < -3 ? 5 : 6
      counts[k]++
    }
    return {
      animation: false, textStyle: baseText, grid: { left: 40, right: 12, top: 14, bottom: 76 },
      tooltip: { trigger: 'axis', confine: true, formatter: (ps: any[]) => `${ps[0].name}: ${ps[0].value} token${ps[0].value === 1 ? '' : 's'}` },
      xAxis: { type: 'category', data: labels, axisLabel: { rotate: 40, fontSize: 11 }, name: 'change in distinct buying addresses', nameLocation: 'middle', nameGap: 62 },
      yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: C.rule } } },
      series: [{ type: 'bar', data: counts.map((v, i) => ({ value: v, itemStyle: { color: i < 7 ? C.violet : i === 7 ? '#b9b09d' : C.green } })) }],
    }
  }, [points])
  return <EChart option={option} height={260} label="Distribution of the per-token change in distinct buying addresses" />
}
