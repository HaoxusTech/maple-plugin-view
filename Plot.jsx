import React, { useEffect, useRef } from "react";
import { init, use } from "echarts/core";
import { LineChart, BarChart, PieChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
use([
  LineChart,
  BarChart,
  PieChart,
  GridComponent,
  TooltipComponent,
  CanvasRenderer,
]);
export default function Plot({ p, select }) {
  const ref = useRef();
  useEffect(() => {
    const chart = init(ref.current);
    const pie = p.type === "pie",
      color = p.items[0].color;
    const data = p.items.map((i) => ({
      name: i.label,
      value: i.value,
      ...(pie || p.type === "bar" ? { itemStyle: { color: i.color } } : {}),
    }));
    chart.setOption({
      textStyle: { fontFamily: "Inter Variable" },
      tooltip: {
        renderMode: "richText",
        trigger: pie ? "item" : "axis",
        confine: true,
      },
      grid: { left: 15, right: 22, bottom: 8, top: 20, containLabel: true },
      ...(!pie && {
        xAxis: {
          type: "category",
          data: p.items.map((i) => i.label),
          boundaryGap: p.type === "bar",
          axisTick: { show: false },
          axisLine: { show: false },
          axisLabel: { margin: 14, color: "#758097" },
        },
        yAxis: {
          type: "value",
          axisLabel: {
            formatter: (v) =>
              new Intl.NumberFormat("en", { notation: "compact" }).format(v),
            color: "#758097",
          },
          splitLine: { lineStyle: { type: "dashed", color: "#e4e7f0" } },
        },
      }),
      series: [
        {
          type: p.type,
          data,
          radius: ["45%", "75%"],
          smooth: 0.28,
          symbol: "circle",
          symbolSize: 9,
          barMaxWidth: 50,
          lineStyle: { width: 3, color },
          itemStyle: {
            color,
            borderWidth: 2,
            borderColor: "#fff",
            borderRadius: 5,
          },
          ...(p.type === "line" && {
            areaStyle: {
              color: {
                type: "linear",
                x: 0,
                y: 0,
                x2: 0,
                y2: 1,
                colorStops: [
                  { offset: 0, color: color + "65" },
                  { offset: 1, color: color + "06" },
                ],
              },
            },
          }),
        },
      ],
    });
    chart.on("click", (e) => {
      if (select && p.items[e.dataIndex]) select(p.items[e.dataIndex].id);
    });
    const ob = new ResizeObserver(() => chart.resize());
    ob.observe(ref.current);
    return () => {
      ob.disconnect();
      chart.dispose();
    };
  }, [JSON.stringify(p)]);
  return <div className="plot" ref={ref} />;
}
