import { useMemo } from 'react'
import EChart, { useChartPalette } from './EChart'
import type { Point } from '../api/client'
import { int, pct, signedPct, usd } from '../api/format'

export type Metric = 'buyers' | 'mix' | 'volume' | 'price' | 'repeat'
export const METRICS: { id: Metric; label: string }[] = [
  { id: 'buyers', label: 'Buying addresses' }, { id: 'mix', label: 'Who is buying' }, { id: 'volume', label: 'Gross volume' },
  { id: 'price', label: 'Price' }, { id: 'repeat', label: 'Repeat buying' }]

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
    return { p, a: null, b: p.repeat_ratio, d: p.repeat_ratio }
  })
  const have = rows.filter((r) => r.d !== null) as { p: Point; a: number | null; b: number | null; d: number }[]
  have.sort((x, y) => x.d - y.d || (x.p.mint < y.p.mint ? -1 : 1))
  return { have, missing: rows.length - have.length }
}

export function DotPlot({ points, metric, log, onPick }: { points: Point[]; metric: Metric; log: boolean; onPick: (id: string) => void }) {
  const { C, baseText } = useChartPalette()
  const { have } = useMemo(() => metricRows(points, metric), [points, metric])
  const pair = metric === 'buyers' || metric === 'volume'
  const tr = (v: number) => (pair && log ? Math.log1p(Math.max(v, 0)) : v)
  const inv = (v: number) => (pair && log ? Math.expm1(v) : v)
  const fmt = (v: number) => (metric === 'volume' ? usd(v) : metric === 'buyers' ? int(Math.round(v)) : metric === 'mix' ? int(Math.abs(Math.round(v))) : metric === 'price' ? signedPct(v) : pct(v))
  const names = have.map((r, i) => `${r.p.symbol.toUpperCase().slice(0, 10)}​${'​'.repeat(i % 3)}`)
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
    } else {
      series.push({
        type: 'bar', name: metric, barMaxWidth: 13, cursor: 'pointer', z: 2,
        data: have.map((r, i) => ({
          value: [r.d, i],
          itemStyle: {
            color: metric === 'repeat' ? C.accent : r.d >= 0 ? C.green : C.violet,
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
            const st = r.p.after - r.p.appeared
            return head + `Left (day before only): ${int(r.p.before - st)}<br/>Stayed (both days): ${int(st)}<br/>New (day after only): ${int(r.p.appeared)}<br/>${pct(r.d)} of day-after buying addresses were new`
          }
          if (metric === 'price') return head + `Median trade price (hr −1 vs hr 23–24): <b>${signedPct(r.d)}</b>`
          return head + `<b>${int(r.p.returned)}</b> of <b>${int(r.p.appeared)}</b> new day-one addresses bought again (${pct(r.d)})`
        },
      },
      xAxis: {
        type: 'value',
        axisLabel: { color: C.muted, formatter: (v: number) => fmt(inv(v)), hideOverlap: true },
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: C.rule, type: 'dashed' } },
        min: pair && log ? 0 : undefined,
        name: pair && log ? 'log scale · raw units on ticks' : '',
        nameTextStyle: { color: C.muted, fontSize: 11.5 },
        nameLocation: 'middle', nameGap: 25,
      },
      yAxis: {
        type: 'category', data: names,
        axisLabel: { fontSize: 11.5, fontWeight: 600, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: C.ink },
        axisTick: { show: false },
        axisLine: { lineStyle: { color: C.rule } },
      },
      series,
    }
  }, [have, metric, log, C, baseText]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!have.length) return <p className="muted">No token has this measure available in the current sample.</p>
  return (
    <EChart option={option} height={Math.max(170, have.length * 22 + 64)} onPick={(q) => have[q.dataIndex] && onPick(have[q.dataIndex].p.event_id)}
      label={`${metric} for ${have.length} tokens, day before and day after activation. A table of the same values follows.`} />
  )
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

export function EventChart({ series, t0, candles, height = 300 }: { series: { start: number; buyers: (number | null)[]; window_states: string[] }; t0: number; candles?: [number, string, boolean][]; height?: number }) {
  const { C, baseText } = useChartPalette()
  const option = useMemo(() => {
    const hours = series.buyers.map((_, i) => i - 48)
    const price = new Map<number, number>()
    for (const c of candles ?? []) if (!c[2]) price.set(Math.floor((c[0] - series.start) / 3600), Number(c[1]))
    const hasPrice = price.size > 3
    return {
      animation: false, textStyle: baseText,
      grid: { left: 48, right: hasPrice ? 60 : 18, top: 52, bottom: 44 },
      tooltip: {
        trigger: 'axis', confine: true,
        axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(148,163,184,0.12)' } },
        backgroundColor: C.tooltipBg, borderColor: C.tooltipBorder, borderWidth: 1, padding: [10, 14],
        textStyle: { color: C.tooltipText, fontSize: 12.5 },
        extraCssText: 'border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,0.22);',
        formatter: (ps: any[]) => {
          const i = ps[0].dataIndex, h = hours[i]
          const v = series.buyers[i]
          const pVal = price.get(i)
          const pLine = pVal !== undefined ? `<br/>Pool close: <b>$${pVal < 1 ? pVal.toPrecision(4) : pVal.toFixed(2)}</b>` : ''
          return `<div style="font-weight:700;margin-bottom:3px">Hour ${h >= 0 ? '+' + h : h} relative to activation</div>` +
            (v === null ? 'No complete data for this hour' : `<b>${int(v)}</b> distinct buying addresses`) + pLine
        },
      },
      xAxis: {
        type: 'category', data: hours, name: 'hours relative to CoinGecko activation', nameLocation: 'middle', nameGap: 28,
        nameTextStyle: { color: C.muted, fontSize: 11.5 },
        axisLine: { lineStyle: { color: C.rule } },
        axisLabel: { color: C.muted, interval: 11, formatter: (v: string) => (Number(v) > 0 ? '+' + v : v) },
        axisTick: { alignWithLabel: true, lineStyle: { color: C.rule } },
      },
      yAxis: [{
        type: 'value', name: 'buyers / hr', nameGap: 10, nameTextStyle: { align: 'left', color: C.muted, fontSize: 11 },
        minInterval: 1, axisLabel: { color: C.muted },
        splitLine: { lineStyle: { color: C.rule, type: 'dashed' } },
      }, ...(hasPrice ? [{
        type: 'value', name: 'price (USD)', nameGap: 10, nameTextStyle: { color: C.muted, fontSize: 11 },
        scale: true, splitLine: { show: false },
        axisLabel: { color: C.muted, formatter: (v: number) => (v < 1 ? v.toPrecision(3) : v.toFixed(2)) },
      }] : [])],
      series: [{
        type: 'bar', name: 'buyers', barCategoryGap: '18%',
        data: series.buyers.map((v, i) => ({
          value: v,
          itemStyle: { color: i < 48 ? C.violet : C.green, borderRadius: [3, 3, 0, 0] },
        })),
        markLine: {
          silent: true, symbol: ['none', 'none'],
          lineStyle: { color: C.ink, width: 2, type: 'solid' },
          label: {
            formatter: 'T · activation', color: C.badgeText, backgroundColor: C.badgeBg,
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
  }, [series, candles, C, baseText])
  return <EChart option={option} height={height} label={`Distinct buying addresses per hour from 48 hours before to 48 hours after activation at ${new Date(t0 * 1000).toISOString()}`} />
}

const gap = (s: string) => ({ capped: 'page cap', pending: 'pending', empty_review: 'no trades', not_collected: 'not collected', error: 'failed', unavailable: 'unavailable', expired: 'expired' }[s] ?? s)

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
          return `<div style="font-weight:700;margin-bottom:3px">${ps[0].name}</div><b>${cnt}</b> token${cnt === 1 ? '' : 's'} (${pct(cnt / total, 1)} of sample)`
        },
      },
      xAxis: {
        type: 'category', data: labels,
        axisLine: { lineStyle: { color: C.rule } },
        axisTick: { show: false },
        axisLabel: { rotate: 38, fontSize: 11, color: C.muted },
        name: 'change in distinct buying addresses', nameTextStyle: { color: C.muted, fontSize: 11.5 }, nameLocation: 'middle', nameGap: 64,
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
  return <EChart option={option} height={270} label="Distribution of the per-token change in distinct buying addresses" />
}
