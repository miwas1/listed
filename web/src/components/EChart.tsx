import { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import { BarChart, CustomChart, LineChart, ScatterChart } from 'echarts/charts'
import { GridComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'

echarts.use([BarChart, LineChart, ScatterChart, CustomChart, GridComponent, TooltipComponent, MarkLineComponent, MarkAreaComponent, SVGRenderer])

type Props = { option: unknown; height: number; label: string; onPick?: (p: { dataIndex: number; name: string; seriesName?: string }) => void }

export default function EChart({ option, height, label, onPick }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const chart = useRef<echarts.ECharts | null>(null)
  const pick = useRef(onPick)
  pick.current = onPick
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

export const C = { ink: '#14284b', green: '#1f7a4d', violet: '#7d6b9e', muted: '#5d6470', rule: '#d9d1c1', paper: '#f6f1e7', amber: '#a15c00' }
export const baseText = { fontFamily: 'Inter, system-ui, sans-serif', color: C.muted, fontSize: 12 }
