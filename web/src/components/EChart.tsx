import { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import { BarChart, CustomChart, LineChart, ScatterChart } from 'echarts/charts'
import { GridComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { useResolvedTheme, type ResolvedTheme } from './Theme'

echarts.use([BarChart, LineChart, ScatterChart, CustomChart, GridComponent, TooltipComponent, MarkLineComponent, MarkAreaComponent, SVGRenderer])

type Props = { option: unknown; height: number; label: string; onPick?: (p: { dataIndex: number; name: string; seriesName?: string }) => void }

export default function EChart({ option, height, label, onPick }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const chart = useRef<echarts.ECharts | null>(null)
  const pick = useRef(onPick)
  useEffect(() => { pick.current = onPick }, [onPick])
  useEffect(() => {
    if (!el.current) return
    const c = echarts.init(el.current, undefined, { renderer: 'svg' })
    chart.current = c
    c.on('click', (p) => pick.current?.({ dataIndex: p.dataIndex, name: String(p.name), seriesName: p.seriesName }))
    const ro = new ResizeObserver(() => c.resize())
    ro.observe(el.current)
    return () => { ro.disconnect(); c.dispose() }
  }, [])
  useEffect(() => { chart.current?.setOption(option as echarts.EChartsCoreOption, true) }, [option])
  return <div ref={el} role="img" aria-label={label} style={{ height, width: '100%' }} />
}

export type ChartPalette = {
  ink: string
  green: string
  violet: string
  accent: string
  amber: string
  muted: string
  rule: string
  neutral: string
  surface: string
  tooltipBg: string
  tooltipBorder: string
  tooltipText: string
  markArea: string
  badgeBg: string
  badgeText: string
}

const PALETTES: Record<ResolvedTheme, ChartPalette> = {
  light: {
    ink: '#0b1222',
    green: '#059669',
    violet: '#7c3aed',
    accent: '#2563eb',
    amber: '#d97706',
    muted: '#4b5563',
    rule: '#e2e8f0',
    neutral: '#94a3b8',
    surface: '#ffffff',
    tooltipBg: 'rgba(15, 23, 42, 0.96)',
    tooltipBorder: '#334155',
    tooltipText: '#f8fafc',
    markArea: 'rgba(148, 163, 184, 0.13)',
    badgeBg: '#0f172a',
    badgeText: '#ffffff',
  },
  dark: {
    ink: '#f8fafc',
    green: '#34d399',
    violet: '#a78bfa',
    accent: '#60a5fa',
    amber: '#fbbf24',
    muted: '#94a3b8',
    rule: '#24324c',
    neutral: '#64748b',
    surface: '#0f1624',
    tooltipBg: 'rgba(15, 22, 36, 0.98)',
    tooltipBorder: '#334155',
    tooltipText: '#f8fafc',
    markArea: 'rgba(148, 163, 184, 0.10)',
    badgeBg: '#f8fafc',
    badgeText: '#090e1a',
  },
}

export function useChartPalette() {
  const theme = useResolvedTheme()
  const palette = PALETTES[theme]
  const baseText = { fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif', color: palette.muted, fontSize: 12 }
  return { C: palette, baseText, theme }
}

export const C = PALETTES.light
export const baseText = { fontFamily: 'Inter, system-ui, sans-serif', color: C.muted, fontSize: 12 }
