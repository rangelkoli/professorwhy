"use client";

import type { BeatSimulation, ChangeSimulationTrack } from "@/lib/scene";
import {
  changeMaximum,
  changeReading,
  clampSimulationProgress,
  motionMaximumDistance,
  motionReading,
  transferPosition,
} from "@/lib/simulation";

const START_X = 112;
const END_X = 454;
const TRACK_WIDTH = END_X - START_X;
const LANE_COLORS = ["var(--figure-2)", "var(--figure-4)"] as const;
const FORMATTERS = {
  0: new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }),
  1: new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }),
  2: new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }),
};
const SMALL_FORMATTER = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 });
const COMPACT_FORMATTER = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const SCIENTIFIC_FORMATTER = new Intl.NumberFormat("en-US", { notation: "scientific", maximumSignificantDigits: 2 });

const formatNumber = (value: number, digits: 0 | 1 | 2 = 2) => {
  const magnitude = Math.abs(value);
  if (magnitude >= 100_000) return COMPACT_FORMATTER.format(value);
  if (magnitude > 0 && magnitude < 0.00001) return SCIENTIFIC_FORMATTER.format(value);
  if (magnitude > 0 && magnitude < 1) return SMALL_FORMATTER.format(value);
  return FORMATTERS[digits].format(value);
};

const formatAxis = (value: number, maximum: number) => {
  if (Math.abs(maximum) >= 100_000 || (Math.abs(maximum) > 0 && Math.abs(maximum) < 0.00001)) {
    return formatNumber(value);
  }
  return formatNumber(value, Math.abs(maximum) < 100 ? 1 : 0);
};

function Cart({ x, y, color, distancePx }: { x: number; y: number; color: string; distancePx: number }) {
  const angle = (distancePx / 7) * (180 / Math.PI);
  return (
    <g transform={`translate(${x} ${y})`} stroke="var(--marker-ink)" strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round">
      <path d="M-28 -15h8l7 23h38" fill="none" />
      <rect x={-28} y={-25} width={56} height={24} rx={6} fill={`color-mix(in oklch, var(--background) 82%, ${color})`} stroke={color} />
      <path d="M-21 -19h42" stroke={color} strokeWidth={1} opacity={0.7} />
      {[-17, 18].map((offset) => (
        <g key={offset} transform={`translate(${offset} 6) rotate(${angle})`}>
          <circle r={7} fill="var(--background)" stroke={color} />
          <path d="M-4 0h8M0 -4v8" stroke={color} strokeWidth={1.2} />
        </g>
      ))}
    </g>
  );
}

function Ball({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke={color} strokeWidth={1.8}>
      <circle r={16} fill={`color-mix(in oklch, var(--background) 72%, ${color})`} />
      <ellipse rx={6} ry={15} fill="none" opacity={0.6} />
      <path d="M-12 -10q12 8 24 0M-12 10q12-8 24 0" fill="none" opacity={0.55} />
      <circle cx={-5} cy={-6} r={2} fill="var(--background)" stroke="none" opacity={0.9} />
    </g>
  );
}

function Block({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke="var(--marker-ink)" strokeWidth={1.8} strokeLinejoin="round">
      <path d="M-19 -19 0 -29 19 -19 0 -9Z" fill={`color-mix(in oklch, var(--background) 68%, ${color})`} stroke={color} />
      <path d="M-19 -19 0 -9V15l-19-10Z" fill={`color-mix(in oklch, var(--background) 84%, ${color})`} stroke={color} />
      <path d="M0 -9 19 -19V5L0 15Z" fill={`color-mix(in oklch, var(--background) 74%, ${color})`} stroke={color} />
    </g>
  );
}

function MotionStage({ simulation, progress }: { simulation: Extract<BeatSimulation, { kind: "motion" }>; progress: number }) {
  const maximum = motionMaximumDistance(simulation) || 1;
  const elapsed = simulation.seconds * progress;
  const lanes = simulation.tracks.length === 1 ? [208] : [151, 264];
  return (
    <g className="beat-simulation" style={{ fontFamily: "var(--font-marker)" }}>
      <title>Motion simulation over {formatNumber(simulation.seconds, 1)} seconds</title>
      <text x={24} y={32} fill="var(--marker-ink)" fontSize={17} fontWeight={700}>Motion</text>
      <text x={24} y={52} fill="var(--muted-foreground)" fontSize={11}>d = v₀t + ½at²</text>
      <text x={496} y={34} textAnchor="end" fill="var(--marker-blue)" fontSize={16} fontWeight={700}>
        {formatNumber(elapsed)} s
      </text>
      {[0, 1, 2, 3, 4].map((tick) => {
        const x = START_X + (TRACK_WIDTH * tick) / 4;
        return (
          <g key={tick}>
            <line x1={x} y1={83} x2={x} y2={300} stroke="var(--muted-foreground)" strokeOpacity={0.16} strokeDasharray="3 5" />
            <text x={x} y={75} textAnchor="middle" fill="var(--muted-foreground)" fontSize={10}>
              {formatAxis((maximum * tick) / 4, maximum)} m
            </text>
          </g>
        );
      })}
      {simulation.tracks.map((track, index) => {
        const y = lanes[index];
        const color = LANE_COLORS[index];
        const reading = motionReading(track, simulation.seconds, progress);
        const distancePx = (reading.distance / maximum) * TRACK_WIDTH;
        const x = START_X + distancePx;
        const object = <>
          {track.object === "cart" && <Cart x={x} y={y} color={color} distancePx={distancePx} />}
          {track.object === "ball" && <Ball x={x} y={y - 7} color={color} />}
          {track.object === "block" && <Block x={x} y={y - 1} color={color} />}
        </>;
        return (
          <g key={index}>
            <text x={24} y={y - 35} fill={color} fontSize={13} fontWeight={700}>{track.label}</text>
            <text x={496} y={y - 35} textAnchor="end" fill={color} fontSize={12}>
              {formatNumber(reading.distance)} m · {formatNumber(reading.speed, 1)} m/s · a = {formatNumber(track.acceleration, 1)} m/s²
            </text>
            <line x1={START_X} y1={y + 13} x2={END_X} y2={y + 13} stroke="var(--muted-foreground)" strokeOpacity={0.48} strokeWidth={1.5} />
            <line x1={START_X} y1={y + 13} x2={x} y2={y + 13} stroke={color} strokeWidth={3.5} strokeLinecap="round" opacity={0.82} />
            {object}
          </g>
        );
      })}
    </g>
  );
}

function ChangeStage({ simulation, progress }: { simulation: Extract<BeatSimulation, { kind: "change" }>; progress: number }) {
  const maximum = changeMaximum(simulation) || 1;
  const lanes = simulation.tracks.length === 1 ? [197] : [146, 258];
  return (
    <g className="beat-simulation" style={{ fontFamily: "var(--font-marker)" }}>
      <title>Values changing in {simulation.unit}</title>
      <text x={24} y={34} fill="var(--marker-ink)" fontSize={17} fontWeight={700}>Change over time</text>
      <text x={496} y={34} textAnchor="end" fill="var(--muted-foreground)" fontSize={12}>{formatNumber(progress * 100, 0)}% through</text>
      {[0, 1, 2, 3, 4].map((tick) => {
        const x = START_X + (TRACK_WIDTH * tick) / 4;
        return (
          <g key={tick}>
            <line x1={x} y1={90} x2={x} y2={300} stroke="var(--muted-foreground)" strokeOpacity={0.16} strokeDasharray="3 5" />
            <text x={x} y={78} textAnchor="middle" fill="var(--muted-foreground)" fontSize={10}>
              {formatAxis((maximum * tick) / 4, maximum)} {simulation.unit}
            </text>
          </g>
        );
      })}
      {simulation.tracks.map((track: ChangeSimulationTrack, index: number) => {
        const y = lanes[index];
        const color = LANE_COLORS[index];
        const value = changeReading(track, progress);
        const width = (value / maximum) * TRACK_WIDTH;
        return (
          <g key={index}>
            <text x={24} y={y - 19} fill={color} fontSize={13} fontWeight={700}>{track.label}</text>
            <text x={496} y={y - 19} textAnchor="end" fill={color} fontSize={13} fontWeight={700}>
              {formatNumber(value)} {simulation.unit}
            </text>
            <rect x={START_X} y={y - 3} width={TRACK_WIDTH} height={18} rx={9} fill="var(--muted-foreground)" fillOpacity={0.13} />
            <rect x={START_X} y={y - 3} width={width} height={18} rx={9} fill={color} fillOpacity={0.82} />
            <circle cx={START_X + width} cy={y + 6} r={6} fill="var(--background)" stroke={color} strokeWidth={2.5} />
            <line x1={START_X + (track.start / maximum) * TRACK_WIDTH} y1={y - 8} x2={START_X + (track.start / maximum) * TRACK_WIDTH} y2={y + 20} stroke={color} strokeWidth={1.5} strokeDasharray="2 3" opacity={0.65} />
          </g>
        );
      })}
    </g>
  );
}

function TransferStage({ simulation, progress }: { simulation: Extract<BeatSimulation, { kind: "transfer" }>; progress: number }) {
  const route = simulation.stops.map((_, index) => 62 + (396 * index) / (simulation.stops.length - 1));
  const position = transferPosition(progress, route.length);
  const tokenX = route[position.segment] + (route[position.segment + 1] - route[position.segment]) * position.progress;
  const passedStops = position.segment + (position.progress === 1 ? 1 : 0);
  return (
    <g className="beat-simulation" style={{ fontFamily: "var(--font-marker)" }}>
      <title>{simulation.label} moving through {simulation.stops.join(", then ")}</title>
      <text x={24} y={34} fill="var(--marker-ink)" fontSize={17} fontWeight={700}>Transfer</text>
      <text x={496} y={34} textAnchor="end" fill="var(--marker-blue)" fontSize={13} fontWeight={700}>{simulation.label}</text>
      <line x1={route[0]} y1={207} x2={route.at(-1)} y2={207} stroke="var(--muted-foreground)" strokeWidth={4} strokeOpacity={0.24} strokeLinecap="round" />
      <line x1={route[0]} y1={207} x2={tokenX} y2={207} stroke="var(--marker-blue)" strokeWidth={4} strokeLinecap="round" />
      {route.map((x, index) => (
        <g key={index}>
          <circle cx={x} cy={207} r={index <= passedStops ? 8 : 6} fill={index <= passedStops ? "var(--marker-blue)" : "var(--background)"} stroke="var(--marker-blue)" strokeWidth={2} />
          <text x={x} y={238} textAnchor="middle" fill="var(--marker-ink)" fontSize={12} fontWeight={index === passedStops ? 700 : 400}>
            {simulation.stops[index]}
          </text>
        </g>
      ))}
      <g transform={`translate(${tokenX} 163)`}>
        <line y1={18} y2={36} stroke="var(--marker-blue)" strokeWidth={1.5} strokeDasharray="3 3" />
        <rect x={-15} y={-15} width={30} height={30} rx={9} fill="var(--marker-blue)" />
        <path d="M-7 -4 0 -9 7 -4v9h-14Z M0 -9v14M-7 -4H7" fill="none" stroke="var(--background)" strokeWidth={1.5} strokeLinejoin="round" />
      </g>
      <text x={260} y={292} textAnchor="middle" fill="var(--muted-foreground)" fontSize={11}>
        Stop {Math.min(position.segment + (position.progress > 0 ? 2 : 1), route.length)} of {route.length}
      </text>
    </g>
  );
}

export function BeatSimulationArt({ simulation, progress, reduced }: { simulation: BeatSimulation; progress: number; reduced: boolean }) {
  const t = reduced ? 1 : clampSimulationProgress(progress);
  switch (simulation.kind) {
    case "motion":
      return <MotionStage simulation={simulation} progress={t} />;
    case "change":
      return <ChangeStage simulation={simulation} progress={t} />;
    case "transfer":
      return <TransferStage simulation={simulation} progress={t} />;
  }
}
