import React from 'react';
import type { InboxItem } from '../api/devnest';

interface SeriesPoint {
  date: string;
  pr_cycle_time_hours: number;
  review_latency_hours: number;
  ci_reliability_pct: number;
  commits_count: number;
}

export const VelocityChart: React.FC<{ data: SeriesPoint[] }> = ({ data }) => {
  if (!data || data.length === 0) {
    return <div className="empty-box">No daily metric history available yet.</div>;
  }

  const width = 680;
  const height = 220;
  const padLeft = 40;
  const padRight = 20;
  const padTop = 20;
  const padBottom = 34;

  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(
    14,
    ...data.map((d) => Math.max(d.pr_cycle_time_hours, d.review_latency_hours))
  );

  const toX = (i: number) =>
    padLeft + (data.length > 1 ? (i / (data.length - 1)) * plotW : plotW / 2);
  const toY = (val: number) => padTop + plotH - (val / maxVal) * plotH;

  const cyclePath = data
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(d.pr_cycle_time_hours).toFixed(1)}`)
    .join(' ');

  const reviewPath = data
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(d.review_latency_hours).toFixed(1)}`)
    .join(' ');

  return (
    <div className="chart-wrapper">
      <div className="chart-legend">
        <span className="legend-item">
          <span className="dot dot-primary" /> PR Cycle Time (hours)
        </span>
        <span className="legend-item">
          <span className="dot dot-secondary" /> First Review Latency (hours)
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="svg-chart">
        {[0, 0.25, 0.5, 0.75, 1].map((t, idx) => {
          const y = padTop + plotH * (1 - t);
          const label = (maxVal * t).toFixed(0) + 'h';
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="var(--chart-grid, rgba(15,23,42,0.08))"
                strokeDasharray="3 3"
              />
              <text x={6} y={y + 4} fill="var(--chart-axis, #64748b)" fontSize="10">
                {label}
              </text>
            </g>
          );
        })}

        <path d={cyclePath} fill="none" stroke="var(--chart-line-1, #0f172a)" strokeWidth="2.2" />
        <path
          d={reviewPath}
          fill="none"
          stroke="var(--chart-line-2, #64748b)"
          strokeWidth="2"
          strokeDasharray="5 3"
        />

        {data.map((d, i) => (
          <g key={d.date}>
            <circle
              cx={toX(i)}
              cy={toY(d.pr_cycle_time_hours)}
              r="3.2"
              fill="var(--chart-line-1, #0f172a)"
            >
              <title>{`${d.date}: Cycle Time ${d.pr_cycle_time_hours}h`}</title>
            </circle>
            <circle
              cx={toX(i)}
              cy={toY(d.review_latency_hours)}
              r="3.2"
              fill="var(--chart-line-2, #64748b)"
            >
              <title>{`${d.date}: Review Latency ${d.review_latency_hours}h`}</title>
            </circle>
            {i % 2 === 0 && (
              <text
                x={toX(i)}
                y={height - 10}
                textAnchor="middle"
                fill="var(--chart-axis, #64748b)"
                fontSize="10"
              >
                {d.date.slice(5)}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
};

export const CommitsBarChart: React.FC<{ data: SeriesPoint[] }> = ({ data }) => {
  if (!data || data.length === 0) return null;

  const width = 680;
  const height = 190;
  const padLeft = 36;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxCommits = Math.max(12, ...data.map((d) => d.commits_count));
  const barW = Math.max(14, plotW / data.length - 10);

  return (
    <div className="chart-wrapper">
      <div className="chart-legend">
        <span className="legend-item">
          <span className="dot dot-primary" /> Daily Commit Activity & CI Pass Rate
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="svg-chart">
        {data.map((d, i) => {
          const x = padLeft + (i / data.length) * plotW + 4;
          const barH = (d.commits_count / maxCommits) * plotH;
          const y = padTop + plotH - barH;
          return (
            <g key={d.date}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={4}
                fill="url(#barGradNeutral)"
              >
                <title>{`${d.date}: ${d.commits_count} commits • CI ${d.ci_reliability_pct}%`}</title>
              </rect>
              {i % 2 === 0 && (
                <text
                  x={x + barW / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fill="var(--chart-axis, #64748b)"
                  fontSize="10"
                >
                  {d.date.slice(5)}
                </text>
              )}
            </g>
          );
        })}
        <defs>
          <linearGradient id="barGradNeutral" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-bar-start, #334155)" />
            <stop offset="100%" stopColor="var(--chart-bar-end, #0f172a)" />
          </linearGradient>
        </defs>
      </svg>
    </div>
  );
};

export const PriorityBreakdownBar: React.FC<{ item: InboxItem }> = ({ item }) => {
  const total = Math.max(1, item.priority_score);
  const factors = [
    { label: 'Urgency', val: item.urgency_score, color: 'var(--chart-f1, #0f172a)' },
    { label: 'Age Weight', val: item.age_weight, color: 'var(--chart-f2, #334155)' },
    { label: 'Assignment', val: item.direct_assignment_score, color: 'var(--chart-f3, #475569)' },
    { label: 'Blocking', val: item.blocking_factor, color: 'var(--chart-f4, #64748b)' },
    { label: 'Repo Weight', val: item.repo_weight, color: 'var(--chart-f5, #94a3b8)' },
  ];

  return (
    <div className="score-breakdown">
      <div className="score-bar-track">
        {factors.map((f) => (
          <div
            key={f.label}
            style={{
              width: `${(f.val / total) * 100}%`,
              backgroundColor: f.color,
            }}
            className="score-bar-seg"
            title={`${f.label}: +${f.val}`}
          />
        ))}
      </div>
      <div className="score-factors-row">
        {factors.map((f) => (
          <span key={f.label} className="score-chip">
            <span className="score-dot" style={{ backgroundColor: f.color }} />
            {f.label}: <strong>+{f.val}</strong>
          </span>
        ))}
      </div>
    </div>
  );
};
