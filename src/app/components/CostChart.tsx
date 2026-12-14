'use client';

import Image from 'next/image';
import { MousePointer2, Touchpad } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { getModelLogoClass, getModelLogoPath } from './utils';
import { parseModelFamily } from '../lib/models';

/**
 * Accuracy vs cost, time or tokens, drawn as plain SVG so hover is predictable: every line has a wide
 * invisible hit stroke, hover is resolved from the element under the pointer (no
 * enter/leave races), and a click or tap pins a family so touch users get the same view.
 */

export type CostInput = {
  id: string;
  name: string;
  score: number;
  totalCost: number;
  avgLatencyMs: number;
  avgCompletionTokens: number;
};

export type ValueMetric = 'cost' | 'time' | 'tokens';

type ValuePoint = {
  id: string;
  name: string;
  familyKey: string;
  effort: string | null;
  /** The value on the X axis for the chosen metric. */
  x: number;
  score: number;
  input: CostInput;
};

type ValueFamily = {
  key: string;
  name: string;
  logoPath: string | null;
  points: ValuePoint[];
  best: ValuePoint;
  color: string;
};

type CostScale = 'log' | 'linear';

const DEFAULT_VALUE_FAMILIES = 8;
// Each lab keeps one hue; its families step through lightness and a small hue drift so lines stay distinct.
// `neutral` labs (monochrome brands) get a lightness lift so they read as near-white on the dark surface.
const LAB_HUES: Record<string, { hue: number; chroma: number; neutral?: boolean }> = {
  anthropic: { hue: 42, chroma: 1 },
  google: { hue: 155, chroma: 0.9 },
  openai: { hue: 255, chroma: 0.55, neutral: true },
  'x-ai': { hue: 292, chroma: 1 },
  'z-ai': { hue: 222, chroma: 0.9 },
  qwen: { hue: 340, chroma: 0.9 },
  meta: { hue: 262, chroma: 1 },
  'meta-llama': { hue: 262, chroma: 1 },
};
const SHADE_STEPS = [
  { dl: 0, dh: 0 },
  { dl: -0.1, dh: 30 },
  { dl: 0.07, dh: -26 },
  { dl: -0.17, dh: 56 },
  { dl: 0.12, dh: -50 },
];

export function familyColor(provider: string, shade: number) {
  const lab = LAB_HUES[provider] ?? { hue: 75, chroma: 0.25, neutral: true };
  const step = SHADE_STEPS[shade % SHADE_STEPS.length];
  const base = lab.neutral ? 'var(--lab-l) + 0.12' : 'var(--lab-l)';
  return `oklch(calc(${base} + ${step.dl}) calc(var(--lab-c) * ${lab.chroma}) ${lab.hue + step.dh})`;
}

// "GPT-6 Astra [high]" -> one family ("GPT-6 Astra"), drawn as a single line across effort levels.
function modelFamily(model: { id: string; name: string }) {
  return parseModelFamily(model);
}

/** Variants of the strongest families, so the default chart shows whole lines rather than stray points. */
export function defaultValueSelection(models: { id: string; name: string; score: number }[]): Set<string> {
  const bestByFamily = new Map<string, number>();
  for (const m of models) {
    const key = modelFamily(m).key;
    bestByFamily.set(key, Math.max(bestByFamily.get(key) ?? 0, m.score));
  }
  const topFamilies = new Set(
    [...bestByFamily.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, DEFAULT_VALUE_FAMILIES)
      .map(([key]) => key)
  );
  return new Set(models.filter((m) => topFamilies.has(modelFamily(m).key)).map((m) => m.id));
}

// Points no cheaper model beats on accuracy, in cost order.
function paretoFrontier(points: ValuePoint[]): ValuePoint[] {
  const byCost = [...points].sort((a, b) => a.x - b.x || b.score - a.score);
  let best = -Infinity;
  return byCost.filter((p) => {
    if (p.score <= best) return false;
    best = p.score;
    return true;
  });
}

function logCostTicks(min: number, max: number): number[] {
  const ticksWith = (mantissas: number[]) => {
    const out: number[] = [];
    for (let exp = Math.floor(Math.log10(min)); exp <= Math.ceil(Math.log10(max)); exp += 1) {
      for (const m of mantissas) {
        const v = Number((m * 10 ** exp).toPrecision(6));
        if (v >= min && v <= max) out.push(v);
      }
    }
    return out;
  };
  // A narrow range (e.g. 10s to 70s) gets only two or three 1-2-5 ticks; fill it in.
  const coarse = ticksWith([1, 2, 5]);
  return coarse.length >= 4 ? coarse : ticksWith([1, 1.5, 2, 3, 5, 7]);
}

function linearCostTicks(max: number): number[] {
  const raw = max / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => Number((i * step).toPrecision(6)));
}

function formatCost(v: number) {
  if (v === 0) return '$0';
  if (v >= 0.01 && v < 1) return `$${v.toFixed(2)}`;
  return `$${Number(v.toPrecision(2))}`;
}

function formatSeconds(v: number) {
  if (v === 0) return '0s';
  if (v < 60) return `${Number(v.toPrecision(2))}s`;
  const m = Math.floor(v / 60);
  const sec = Math.round(v - m * 60);
  return sec === 0 ? `${m}m` : `${m}m ${sec}s`;
}

function formatSecondsExact(v: number) {
  if (v < 60) return `${v.toFixed(v < 10 ? 2 : 1)}s`;
  const m = Math.floor(v / 60);
  return `${m}m ${String(Math.round(v - m * 60)).padStart(2, '0')}s`;
}

function formatTokens(v: number) {
  if (v === 0) return '0';
  if (v < 1000) return String(Number(v.toPrecision(2)));
  return `${Number((v / 1000).toPrecision(2))}k`;
}

function formatTokensExact(v: number) {
  return v < 1000 ? String(Math.round(v)) : `${(v / 1000).toFixed(v < 10_000 ? 2 : 1)}k`;
}

// Every metric reads "lower is cheaper", so the frontier and "Better" corner work the same for all three.
const METRICS: Record<
  ValueMetric,
  { label: string; axis: string; value: (m: CostInput) => number; tick: (v: number) => string; exact: (v: number) => string; missing: string }
> = {
  cost: {
    label: 'Cost',
    axis: 'Run cost ($)',
    value: (m) => m.totalCost,
    tick: formatCost,
    exact: (v) => `$${v.toFixed(2)}`,
    missing: 'cost',
  },
  time: {
    label: 'Time',
    axis: 'Average time per puzzle',
    value: (m) => m.avgLatencyMs / 1000,
    tick: formatSeconds,
    exact: formatSecondsExact,
    missing: 'timing',
  },
  tokens: {
    label: 'Tokens',
    axis: 'Output tokens per puzzle',
    value: (m) => m.avgCompletionTokens,
    tick: formatTokens,
    exact: formatTokensExact,
    missing: 'token',
  },
};

/** A value tag pinned to an axis, filled with the series color. Width is estimated from the mono glyph width. */
function AxisTag({ x, y, text, color, anchor }: { x: number; y: number; text: string; color: string; anchor: 'end' | 'middle' }) {
  const width = text.length * 7 + 11;
  // Kept inside the SVG so a wide value never clips at the left edge.
  const left = Math.max(1, anchor === 'end' ? x - width : x - width / 2);
  return (
    <g className="value-axis-tag" style={{ color }}>
      <rect x={left} y={y - 10.5} width={width} height={21} rx={5} fill="currentColor" />
      <text x={left + width / 2} y={y} textAnchor="middle" dominantBaseline="central" fontSize={11.5}>
        {text}
      </text>
    </g>
  );
}

function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((prev) =>
        Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5 ? prev : { width, height }
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

function TrendIcon() {
  return (
    <svg width="16" height="16" aria-hidden="true" fill="currentColor">
      <path d="M2 13 8 6 14 3" stroke="currentColor" strokeWidth="1.5" fill="none" />
      <circle cx="2" cy="13" r="2" />
      <circle cx="8" cy="6" r="2" />
      <circle cx="14" cy="3" r="2" />
    </svg>
  );
}

function ChartControls({
  showTrends,
  onTrends,
  showPareto,
  onPareto,
  scale,
  onScale,
}: {
  showTrends: boolean;
  onTrends: (v: boolean) => void;
  showPareto: boolean;
  onPareto: (v: boolean) => void;
  scale: CostScale;
  onScale: (v: CostScale) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => onTrends(!showTrends)}
        aria-pressed={showTrends}
        title="Show trend lines for all models across all runs"
        className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-3 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] aria-pressed:border-[var(--accent-border)] aria-pressed:bg-[var(--accent-light)] aria-pressed:text-[var(--accent)]"
      >
        <TrendIcon />
        Trend lines
      </button>
      <button
        type="button"
        onClick={() => onPareto(!showPareto)}
        aria-pressed={showPareto}
        className="inline-flex h-8 items-center gap-2 rounded-lg border px-3 text-[13px] font-medium transition-colors hover:text-[var(--text-primary)]"
        style={{
          background: showPareto ? 'var(--accent-light)' : 'var(--surface-raised)',
          borderColor: showPareto ? 'var(--accent-border)' : 'var(--border)',
          color: showPareto ? 'var(--accent)' : 'var(--text-secondary)',
        }}
      >
        <svg width="18" height="10" aria-hidden="true">
          <path d="M1 9 L7 4 L17 1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="3 2.5" strokeLinecap="round" />
        </svg>
        Pareto frontier
      </button>
      <div
        role="group"
        aria-label="Horizontal axis scale"
        className="inline-flex h-8 items-center rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-0.5"
      >
        {(['linear', 'log'] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onScale(option)}
            aria-pressed={scale === option}
            className="h-full rounded-md px-3 text-[13px] font-medium capitalize transition-colors"
            style={{
              background: scale === option ? 'var(--surface)' : 'transparent',
              color: scale === option ? 'var(--text-primary)' : 'var(--text-tertiary)',
              boxShadow: scale === option ? 'inset 0 0 0 1px var(--border)' : undefined,
            }}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

function MetricSwitch({ metric, onMetric }: { metric: ValueMetric; onMetric: (v: ValueMetric) => void }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="text-[13px] font-medium text-[var(--text-secondary)]">Accuracy vs</span>
      <div
        role="group"
        aria-label="Compare accuracy against"
        className="inline-flex h-8 items-center rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-0.5"
      >
        {(Object.keys(METRICS) as ValueMetric[]).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onMetric(option)}
            aria-pressed={metric === option}
            className="h-full rounded-md px-3 text-[13px] font-medium transition-colors hover:text-[var(--text-primary)]"
            style={{
              background: metric === option ? 'var(--accent-light)' : 'transparent',
              color: metric === option ? 'var(--accent)' : 'var(--text-tertiary)',
              boxShadow: metric === option ? 'inset 0 0 0 1px var(--accent-border)' : undefined,
            }}
          >
            {METRICS[option].label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function CostChart({ models, onReset }: { models: CostInput[]; onReset?: () => void }) {
  const [metric, setMetric] = useState<ValueMetric>('cost');
  const config = METRICS[metric];
  const [scale, setScale] = useState<CostScale>('log');
  const [showPareto, setShowPareto] = useState(true);
  const [display, setDisplay] = useState<'all' | 'best' | 'trends'>('all');
  const bestOnly = display === 'best';
  const showTrends = display === 'trends';
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [hoverPointId, setHoverPointId] = useState<string | null>(null);
  const [wrapRef, size] = useElementSize<HTMLDivElement>();

  const data = useMemo(() => {
    const points: ValuePoint[] = models.flatMap((m) => {
      const x = METRICS[metric].value(m);
      if (!(x > 0)) return [];
      const family = modelFamily(m);
      return [{
        id: m.id,
        name: m.name,
        familyKey: family.key,
        effort: family.effort,
        x,
        score: m.score,
        input: m,
      }];
    });

    const byFamily = new Map<string, ValueFamily & { provider: string }>();
    for (const point of points) {
      const meta = modelFamily(point);
      const family = byFamily.get(point.familyKey) ?? {
        key: point.familyKey,
        name: meta.name,
        provider: meta.provider,
        logoPath: getModelLogoPath(point.id),
        points: [],
        best: point,
        color: '',
      };
      family.points.push(point);
      if (point.score > family.best.score || (point.score === family.best.score && point.x < family.best.x)) {
        family.best = point;
      }
      byFamily.set(point.familyKey, family);
    }
    const families = [...byFamily.values()].sort((a, b) => b.best.score - a.best.score);
    const shadeByLab = new Map<string, number>();
    for (const family of families) {
      family.points.sort((a, b) => a.x - b.x);
      const shade = shadeByLab.get(family.provider) ?? 0;
      shadeByLab.set(family.provider, shade + 1);
      family.color = familyColor(family.provider, shade);
    }

    const costs = points.map((p) => p.x);
    const scores = points.map((p) => p.score);
    const minCost = costs.length ? Math.min(...costs) : 0.001;
    const maxCost = costs.length ? Math.max(...costs) : 0.1;
    const logDomain: [number, number] = [minCost / 1.35, maxCost * 1.35];
    const linearTicks = linearCostTicks(maxCost * 1.05);
    const lo = scores.length ? Math.min(...scores) : 0;
    const hi = scores.length ? Math.max(...scores) : 100;
    const yStep = 5;
    const yMin = Math.max(0, Math.floor((lo - 2) / yStep) * yStep);
    const yMax = Math.min(100, Math.ceil((hi + 2) / yStep) * yStep);

    return {
      points,
      families,
      familiesByKey: new Map(families.map((f) => [f.key, f])),
      pointsById: new Map(points.map((p) => [p.id, p])),
      bestPoints: families.map(family => family.best),
      xDomain: scale === 'log' ? logDomain : ([0, linearTicks[linearTicks.length - 1]] as [number, number]),
      xTicks: scale === 'log' ? logCostTicks(logDomain[0], logDomain[1]) : linearTicks,
      yDomain: [yMin, yMax] as [number, number],
      yTicks: Array.from({ length: Math.round((yMax - yMin) / yStep) + 1 }, (_, i) => yMin + i * yStep),
    };
  }, [models, scale, metric]);

  // Keep axes and frontier stable while previewing extra efforts.
  const frontier = useMemo(() => paretoFrontier(bestOnly ? data.bestPoints : data.points), [bestOnly, data]);
  const highlighted = new Set(showPareto ? frontier : []);

  // A pinned family that was filtered out shouldn't keep the rest dimmed.
  const pinnedKey = pinned && data.familiesByKey.has(pinned) ? pinned : null;
  const selectedKey = hovered && data.familiesByKey.has(hovered) ? hovered : pinnedKey;
  const previewKey = display === 'all' ? data.families.find(f => f.points.length > 1)?.key : null;
  const activeKey = selectedKey ?? previewKey;
  const margin = { top: 24, right: 28, bottom: 64, left: 56 };
  const plot = {
    x: margin.left,
    y: margin.top,
    w: Math.max(0, size.width - margin.left - margin.right),
    h: Math.max(0, size.height - margin.top - margin.bottom),
  };

  const [x0, x1] = data.xDomain;
  const [y0, y1] = data.yDomain;
  const xScale = (v: number) => {
    if (scale === 'log') {
      const t = (Math.log10(v) - Math.log10(x0)) / (Math.log10(x1) - Math.log10(x0));
      return plot.x + t * plot.w;
    }
    return plot.x + ((v - x0) / (x1 - x0 || 1)) * plot.w;
  };
  const yScale = (v: number) => plot.y + plot.h - ((v - y0) / (y1 - y0 || 1)) * plot.h;
  const linePath = (pts: ValuePoint[]) =>
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(p.x).toFixed(1)} ${yScale(p.score).toFixed(1)}`).join(' ');

  // Resolve hover from whatever is under the pointer, so moving between a line, its
  // points and its label never flickers through an empty state.
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const target = e.target as Element;
    const familyKey = target.closest('[data-family]')?.getAttribute('data-family') ?? null;
    const pointId = target.closest('[data-point]')?.getAttribute('data-point') ?? null;
    if (familyKey !== hovered) setHovered(familyKey);
    if (pointId !== hoverPointId) setHoverPointId(pointId);
  };
  const clearHover = () => {
    setHovered(null);
    setHoverPointId(null);
  };
  const togglePin = (key: string | null) => setPinned((current) => (key === null || current === key ? null : key));

  // Drop tick labels that would collide on narrow plots (roughly 52px per "$0.50").
  const visibleXTicks = data.xTicks
    .filter((t) => {
      const x = xScale(t);
      return x >= plot.x - 1 && x <= plot.x + plot.w + 1;
    })
    .reduce<number[]>((kept, t) => {
      const last = kept[kept.length - 1];
      if (last === undefined || xScale(t) - xScale(last) >= 52) kept.push(t);
      return kept;
    }, []);

  const hoverPoint = hoverPointId ? data.pointsById.get(hoverPointId) : undefined;
  const hoverFamily = hoverPoint ? data.familiesByKey.get(hoverPoint.familyKey) : undefined;
  // Draw the active family last so it sits above the others.
  const orderedFamilies = activeKey
    ? [...data.families.filter((f) => f.key !== activeKey), ...data.families.filter((f) => f.key === activeKey)]
    : data.families;
  const ordered = orderedFamilies.map(family =>
    bestOnly && family.key !== activeKey ? { ...family, points: [family.best] } : family
  );

  const missingCount = models.length - data.points.length;

  if (data.points.length === 0) {
    return (
      <div className="flex h-[clamp(390px,calc(100dvh-21rem),560px)] flex-col items-center justify-center gap-3 text-sm text-[var(--text-tertiary)]">
        {models.length > 0 && <MetricSwitch metric={metric} onMetric={setMetric} />}
        {models.length === 0 ? 'No models selected.' : `None of the selected models have ${config.missing} data.`}
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="rounded-md border border-[var(--border)] px-3 py-1.5 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
          >
            Restore default selection
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <MetricSwitch metric={metric} onMetric={setMetric} />
        <div role="group" aria-label="Runs shown" className="inline-flex h-8 rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-0.5">
          {['All runs', 'Best per model'].map((label, index) => (
            <button
              key={label}
              type="button"
              aria-pressed={bestOnly === (index === 1)}
              onClick={() => setDisplay(index === 1 ? 'best' : showTrends ? 'trends' : 'all')}
              className="rounded-md px-3 text-[13px] font-medium text-[var(--text-secondary)] aria-pressed:bg-[var(--surface)] aria-pressed:text-[var(--text-primary)] aria-pressed:ring-1 aria-pressed:ring-[var(--border)]"
            >
              {label}
            </button>
          ))}
        </div>
        <ChartControls
          showTrends={showTrends}
          onTrends={enabled => setDisplay(enabled ? 'trends' : 'all')}
          showPareto={showPareto}
          onPareto={setShowPareto}
          scale={scale}
          onScale={setScale}
        />
      </div>
      <p className="mb-2 mt-3 text-[13px] text-[var(--text-secondary)]">
        <span className="hidden items-center gap-2 [@media(hover:hover)]:flex">
          <MousePointer2 size={14} aria-hidden />
          Hover to explore reasoning levels · Click to pin a model
        </span>
        <span className="flex items-center gap-2 [@media(hover:hover)]:hidden">
          <Touchpad size={15} aria-hidden />
          Tap a model to explore reasoning levels
        </span>
      </p>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_308px]">
        <div ref={wrapRef} className="value-chart relative h-[clamp(440px,70dvh,640px)] w-full select-none" onPointerLeave={clearHover}>
          {plot.w > 40 && plot.h > 40 && (
            <svg
              width={size.width}
              height={size.height}
              className="block touch-manipulation"
              role="img"
              aria-label={`Accuracy against ${config.axis.split(' (')[0].toLowerCase()} for ${data.families.length} model families`}
              onPointerMove={onPointerMove}
              onPointerDown={onPointerMove}
              onClick={(e) => togglePin((e.target as Element).closest('[data-family]')?.getAttribute('data-family') ?? null)}
            >
              {/* Y grid + labels */}
              {data.yTicks.map((t) => (
                <g key={`y${t}`}>
                  <line x1={plot.x} x2={plot.x + plot.w} y1={yScale(t)} y2={yScale(t)} stroke="var(--chart-grid)" strokeLinecap="round" />
                  <text x={plot.x - 12} y={yScale(t)} textAnchor="end" dominantBaseline="central" className="value-tick" fontSize={13}>
                    {t}%
                  </text>
                </g>
              ))}

              {/* X axis */}
              <line x1={plot.x} x2={plot.x + plot.w} y1={plot.y + plot.h} y2={plot.y + plot.h} stroke="var(--chart-axis)" />
              {visibleXTicks.map((t) => {
                const x = xScale(t);
                return (
                  <g key={`x${t}`}>
                    <line x1={x} x2={x} y1={plot.y + plot.h} y2={plot.y + plot.h + 5} stroke="var(--chart-axis)" />
                    <text x={x} y={plot.y + plot.h + 24} textAnchor="middle" className="value-tick" fontSize={13}>
                      {config.tick(t)}
                    </text>
                  </g>
                );
              })}
              <text x={plot.x + plot.w / 2} y={plot.y + plot.h + 58} textAnchor="middle" className="value-axis-title">
                {config.axis}
              </text>

              {showPareto && frontier.length > 1 && <path d={linePath(frontier)} className="frontier-line" />}

              {/* Crosshair: guides from the hovered point to both axes, under the series so the dot stays on top. */}
              {hoverPoint && hoverFamily && (
                <g key={`guides-${hoverPoint.id}`} className="value-crosshair" style={{ color: hoverFamily.color }} pointerEvents="none">
                  <line
                    x1={xScale(hoverPoint.x)}
                    x2={xScale(hoverPoint.x)}
                    y1={yScale(hoverPoint.score)}
                    y2={plot.y + plot.h}
                    stroke="currentColor"
                    strokeOpacity={0.55}
                    strokeWidth={1.25}
                    strokeDasharray="3 4"
                  />
                  <line
                    x1={plot.x}
                    x2={xScale(hoverPoint.x)}
                    y1={yScale(hoverPoint.score)}
                    y2={yScale(hoverPoint.score)}
                    stroke="currentColor"
                    strokeOpacity={0.55}
                    strokeWidth={1.25}
                    strokeDasharray="3 4"
                  />
                </g>
              )}

              {ordered.map(family => {
                const active = activeKey === family.key;
                if ((!active && !showTrends) || family.points.length < 2) return null;
                const d = linePath(family.points);
                return (
                  <g key={family.key} data-family={family.key} className="cursor-pointer" fill="none" strokeLinecap="round" strokeLinejoin="round">
                    <path d={d} stroke={family.color} strokeWidth={active ? 2.25 : 1.5} opacity={active ? 1 : selectedKey ? 0.2 : 0.7} />
                    <path d={d} stroke="transparent" strokeWidth={active ? 20 : 10} pointerEvents="stroke" />
                  </g>
                );
              })}
              {ordered.map((family) => {
                const active = activeKey === family.key;
                const dimmed = selectedKey !== null && !active;
                return (
                  <g
                    key={family.key}
                    data-family={family.key}
                    style={{ color: family.color, opacity: dimmed ? 0.42 : 1, transition: 'opacity 150ms' }}
                    className="cursor-pointer"
                  >
                    {family.points.map((p, i) => {
                      const cx = xScale(p.x);
                      const cy = yScale(p.score);
                      // Effort labels go above; flip one below when a sibling point sits right on top of it.
                      const crowded = family.points.some(
                        (q, j) => j < i && Math.hypot(xScale(q.x) - cx, yScale(q.score) - cy) < 30
                      );
                      const r = active ? 7 : highlighted.has(p) ? 6 : 4.5;
                      return (
                        <g key={p.id} data-point={p.id}>
                          <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="var(--surface)" strokeWidth={2} />
                          <circle cx={cx} cy={cy} r={12} fill="transparent" />
                          {active && p.effort && (
                            <text x={cx} y={crowded ? cy + r + 17 : cy - r - 9} textAnchor="middle" className="value-effort">
                              {p.effort}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              })}

              {/* Point hit targets above every line, so a point crossed by another family's line stays hoverable. */}
              <g fill="transparent">
                {ordered.flatMap(family => family.points).map((p) => (
                  <g key={`hit-${p.id}`} data-family={p.familyKey} className="cursor-pointer">
                    <circle data-point={p.id} cx={xScale(p.x)} cy={yScale(p.score)} r={10} />
                  </g>
                ))}
              </g>

              {/* Axis value tags for the hovered point, on top of the tick labels they cover. */}
              {hoverPoint && hoverFamily && (
                <g key={`tags-${hoverPoint.id}`} className="value-crosshair" pointerEvents="none">
                  <AxisTag
                    x={plot.x - 4}
                    y={yScale(hoverPoint.score)}
                    text={`${hoverPoint.score.toFixed(1)}%`}
                    color={hoverFamily.color}
                    anchor="end"
                  />
                  <AxisTag
                    x={xScale(hoverPoint.x)}
                    y={plot.y + plot.h + 20}
                    text={config.exact(hoverPoint.x)}
                    color={hoverFamily.color}
                    anchor="middle"
                  />
                </g>
              )}
            </svg>
          )}

          {hoverPoint && hoverFamily && (
            <div
              className="value-tooltip pointer-events-none absolute z-20 min-w-[210px] rounded-xl text-sm"
              style={{
                width: Math.min(250, size.width),
                left: Math.max(0, Math.min(size.width - 250, xScale(hoverPoint.x) - 125)),
                top: yScale(hoverPoint.score) < size.height / 2 ? yScale(hoverPoint.score) + 20 : undefined,
                bottom: yScale(hoverPoint.score) >= size.height / 2 ? size.height - yScale(hoverPoint.score) + 20 : undefined,
                color: hoverFamily.color,
              }}
            >
              <div className="flex items-center gap-2.5 px-3.5 pt-3 pb-2.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: 'currentColor' }} />
                <span className="font-semibold text-[var(--text-primary)]">{hoverFamily.name}</span>
                {hoverPoint.effort && (
                  <span className="ml-auto rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'color-mix(in oklch, currentColor 16%, transparent)' }}>
                    {hoverPoint.effort}
                  </span>
                )}
              </div>
              <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 border-t border-[var(--border-subtle)] px-3.5 pt-2.5 pb-3 text-[13px]">
                {[
                  ['Accuracy', `${hoverPoint.score.toFixed(1)}%`, false],
                  ['Total cost', hoverPoint.input.totalCost > 0 ? `$${hoverPoint.input.totalCost.toFixed(2)}` : '—', metric === 'cost'],
                  ['Time / puzzle', hoverPoint.input.avgLatencyMs > 0 ? formatSecondsExact(hoverPoint.input.avgLatencyMs / 1000) : '—', metric === 'time'],
                  ['Tokens / puzzle', hoverPoint.input.avgCompletionTokens > 0 ? formatTokensExact(hoverPoint.input.avgCompletionTokens) : '—', metric === 'tokens'],
                ].map(([label, value, current]) => (
                  <div key={label as string} className="contents">
                    <dt className={current ? 'text-[var(--text-secondary)]' : 'text-[var(--text-tertiary)]'}>{label}</dt>
                    <dd className={`text-right tabular-nums ${current ? 'font-semibold text-[var(--text-primary)]' : 'font-medium text-[var(--text-secondary)]'}`}>
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>

        <div className="min-w-0 border-t border-[var(--border)] pt-4 lg:relative lg:border-t-0 lg:border-l lg:pt-0">
          <div className="lg:absolute lg:inset-0 lg:overflow-y-auto lg:pl-4">
            <div className="flex justify-between px-2 py-2 text-[13px] font-medium text-[var(--text-secondary)]">
              <span>Model</span><span className="ml-auto">Best</span>
              <span className="w-[76px] text-right" title={config.axis}>{config.label}</span>
            </div>
            {data.families.map(family => (
              <button
                key={family.key}
                type="button"
                aria-pressed={pinnedKey === family.key}
                onPointerEnter={() => setHovered(family.key)}
                onPointerLeave={clearHover}
                onFocus={() => setHovered(family.key)}
                onBlur={clearHover}
                onClick={() => togglePin(family.key)}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-2.5 text-left text-sm font-medium outline-offset-[-2px] transition-colors hover:bg-[var(--row-hover)] aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-[var(--accent-border)]"
                style={{ background: activeKey === family.key ? `color-mix(in srgb, ${family.color} 12%, transparent)` : undefined }}
              >
                <span className="grid size-4 shrink-0 place-items-center" style={{ color: family.color }}>
                  {activeKey === family.key && family.points.length > 1 ? (
                    <TrendIcon />
                  ) : <span className="size-2.5 rounded-full bg-current" />}
                </span>
                {family.logoPath && <Image src={family.logoPath} alt="" width={16} height={16} unoptimized className={`size-[16px] ${getModelLogoClass(family.logoPath)}`} />}
                <span className="truncate" title={family.name}>{family.name}</span>
                <span className="ml-auto tabular-nums">{family.best.score.toFixed(1)}%</span>
                <span className="w-[68px] shrink-0 text-right text-[13px] tabular-nums text-[var(--text-secondary)]">
                  {config.exact(family.best.x)}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {missingCount > 0 && (
        <p className="mt-3 text-center text-xs text-[var(--text-tertiary)]">
          {missingCount === 1 ? '1 model has' : `${missingCount} models have`} no {config.missing} data and {missingCount === 1 ? 'is' : 'are'} left out.
        </p>
      )}

    </div>
  );
}
