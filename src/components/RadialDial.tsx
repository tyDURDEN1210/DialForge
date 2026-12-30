import React, { useMemo, useState, useEffect } from 'react';
import {
  Archive,
  Copy,
  Eye,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Mic,
  Minimize2,
  Music,
  RefreshCw,
  ScanText,
  Scissors,
  ShieldCheck,
  Sparkles,
  Table,
  Volume2,
  VolumeX,
  GitMerge,
  SplitSquareHorizontal,
  FileType2,
} from 'lucide-react';
import type { DialIconKey, DialOption, FileItem, SubOption } from '../shared/types';
import { resolveDial } from '../shared/dialResolver';

export interface HoverTarget {
  actionId: string;
  params?: Record<string, string | number | boolean>;
  label: string;
  requiresReorder?: boolean;
}

interface RadialDialProps {
  files: FileItem[];
  holdMode?: boolean;
  onHoverTargetChange?: (target: HoverTarget | null) => void;
  onExecute: (actionId: string, params?: Record<string, string | number | boolean>, label?: string, requiresReorder?: boolean) => void;
  onClose?: () => void;
  embedded?: boolean;
}

const CX = 260;
const CY = 260;
const HUB_R = 66;
const P_IN = 74;
const P_OUT = 156;
const S_IN = 165;
const S_OUT = 236;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArcWedge(cx: number, cy: number, rIn: number, rOut: number, startAngle: number, endAngle: number): string {
  const sweep = endAngle - startAngle;
  const largeArc = sweep > 180 ? 1 : 0;
  const outerStart = polarToCartesian(cx, cy, rOut, startAngle);
  const outerEnd = polarToCartesian(cx, cy, rOut, endAngle);
  const innerEnd = polarToCartesian(cx, cy, rIn, endAngle);
  const innerStart = polarToCartesian(cx, cy, rIn, startAngle);

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function accentVar(accent: DialOption['accent']): string {
  return `var(--accent-${accent})`;
}

function renderIcon(key: DialIconKey, size = 20, strokeWidth = 2.4) {
  const props = { size, strokeWidth };
  switch (key) {
    case 'convert': return <RefreshCw {...props} />;
    case 'compress': return <Minimize2 {...props} />;
    case 'upscale': return <Maximize2 {...props} />;
    case 'resize': return <Layers {...props} />;
    case 'shield': return <ShieldCheck {...props} />;
    case 'ocr': return <ScanText {...props} />;
    case 'merge': return <GitMerge {...props} />;
    case 'gif': return <Film {...props} />;
    case 'archive': return <Archive {...props} />;
    case 'mic': return <Mic {...props} />;
    case 'volume': return <Volume2 {...props} />;
    case 'scissors': return <Scissors {...props} />;
    case 'music': return <Music {...props} />;
    case 'mute': return <VolumeX {...props} />;
    case 'fileText': return <FileText {...props} />;
    case 'fileWord': return <FileType2 {...props} />;
    case 'images': return <ImageIcon {...props} />;
    case 'split': return <SplitSquareHorizontal {...props} />;
    case 'table': return <Table {...props} />;
    case 'folderOpen': return <FolderOpen {...props} />;
    case 'eye': return <Eye {...props} />;
    case 'copy': return <Copy {...props} />;
    case 'sparkles': return <Sparkles {...props} />;
    case 'layers': return <Layers {...props} />;
    default: return <Sparkles {...props} />;
  }
}

export const RadialDial: React.FC<RadialDialProps> = ({
  files,
  holdMode = false,
  onHoverTargetChange,
  onExecute,
  onClose,
  embedded = false,
}) => {
  const dial = useMemo(() => resolveDial(files), [files]);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredSubId, setHoveredSubId] = useState<string | null>(null);

  useEffect(() => {
    setHoveredIdx(null);
    setHoveredSubId(null);
  }, [files]);

  useEffect(() => {
    if (embedded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [embedded, onClose]);

  const count = Math.max(dial.options.length, 1);
  const wedgeAngle = 360 / count;
  const gapDeg = 3.2;

  const activeOpt = hoveredIdx !== null ? dial.options[hoveredIdx] : null;
  const activeSub = activeOpt?.subOptions?.find((s) => s.id === hoveredSubId) ?? null;

  useEffect(() => {
    if (!onHoverTargetChange) return;
    if (activeOpt && activeSub) {
      onHoverTargetChange({
        actionId: activeSub.actionId,
        params: activeSub.params,
        label: `${activeOpt.label} → ${activeSub.label}`,
        requiresReorder: activeSub.requiresReorder,
      });
    } else if (activeOpt && !activeOpt.subOptions?.length && activeOpt.actionId) {
      onHoverTargetChange({
        actionId: activeOpt.actionId,
        params: activeOpt.params,
        label: activeOpt.label,
        requiresReorder: activeOpt.requiresReorder,
      });
    } else {
      onHoverTargetChange(null);
    }
  }, [activeOpt, activeSub, onHoverTargetChange]);

  const subArcGeometry = useMemo(() => {
    if (hoveredIdx === null || !activeOpt?.subOptions?.length) return [];
    const subs = activeOpt.subOptions;
    const centerAngle = hoveredIdx * wedgeAngle;
    const perSub = Math.min(34, Math.max(24, 156 / subs.length));
    const totalSpan = perSub * subs.length;
    const startBase = centerAngle - totalSpan / 2;

    return subs.map((sub, i) => {
      const a0 = startBase + i * perSub + 1.4;
      const a1 = startBase + (i + 1) * perSub - 1.4;
      const mid = (a0 + a1) / 2;
      const pos = polarToCartesian(CX, CY, (S_IN + S_OUT) / 2, mid);
      return { sub, a0, a1, mid, pos };
    });
  }, [hoveredIdx, activeOpt, wedgeAngle]);

  const bridgePath = useMemo(() => {
    if (hoveredIdx === null || !activeOpt?.subOptions?.length || subArcGeometry.length === 0) return null;
    const first = subArcGeometry[0].a0 - 3;
    const last = subArcGeometry[subArcGeometry.length - 1].a1 + 3;
    return describeArcWedge(CX, CY, P_OUT - 6, S_IN + 8, first, last);
  }, [hoveredIdx, activeOpt, subArcGeometry]);

  const retroTicks = useMemo(() => {
    const arr = [];
    for (let i = 0; i < 48; i++) {
      const deg = i * 7.5;
      const major = i % 4 === 0;
      const p1 = polarToCartesian(CX, CY, HUB_R - (major ? 8 : 5), deg);
      const p2 = polarToCartesian(CX, CY, HUB_R - 1.5, deg);
      arr.push({ deg, major, p1, p2 });
    }
    return arr;
  }, []);

  const handlePrimaryClick = (opt: DialOption, idx: number) => {
    if (opt.subOptions?.length) {
      setHoveredIdx(hoveredIdx === idx ? hoveredIdx : idx);
      return;
    }
    if (opt.actionId) {
      onExecute(opt.actionId, opt.params, opt.label, opt.requiresReorder);
    }
  };

  const handleSubClick = (opt: DialOption, sub: SubOption) => {
    onExecute(sub.actionId, sub.params, `${opt.label} → ${sub.label}`, sub.requiresReorder);
  };

  return (
    <div
      className={`relative flex items-center justify-center ${embedded ? 'w-full h-full' : 'w-screen h-screen'}`}
      onClick={(e) => {
        if (!embedded && e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="relative df-dial-enter"
        style={{ width: embedded ? 'min(100%, 490px)' : 520, height: embedded ? 'min(100%, 490px)' : 520 }}
      >
        <svg
          viewBox="0 0 520 520"
          className="w-full h-full overflow-visible"
          style={{ filter: 'var(--dial-shadow)' }}
          onMouseLeave={() => {
            setHoveredIdx(null);
            setHoveredSubId(null);
          }}
        >
          <defs>
            <pattern id="df-retro-hatch" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(24,24,27,0.12)" strokeWidth="2" />
            </pattern>
          </defs>

          {/* Outer rotary casing dashed ring */}
          <circle
            cx={CX}
            cy={CY}
            r={P_OUT + 6}
            fill="none"
            stroke="#18181b"
            strokeWidth="1.5"
            strokeDasharray="4 6"
            opacity="0.35"
          />

          {/* Invisible hover bridge to sub-arc ring */}
          {bridgePath && (
            <path d={bridgePath} fill="rgba(0,0,0,0.001)" stroke="none" pointerEvents="all" />
          )}

          {/* Primary Wedges */}
          {dial.options.map((opt, idx) => {
            const centerAngle = idx * wedgeAngle;
            const startAngle = centerAngle - wedgeAngle / 2 + gapDeg / 2;
            const endAngle = centerAngle + wedgeAngle / 2 - gapDeg / 2;
            const isHovered = hoveredIdx === idx;
            const rOut = isHovered ? P_OUT + 4 : P_OUT;
            const pathD = describeArcWedge(CX, CY, P_IN, rOut, startAngle, endAngle);
            const pos = polarToCartesian(CX, CY, (P_IN + rOut) / 2, centerAngle);
            const accent = accentVar(opt.accent);

            const fillColor = isHovered ? accent : 'var(--dial-wedge-fill)';
            const textColor = isHovered ? '#faf7f0' : 'var(--dial-text)';

            return (
              <g
                key={opt.id}
                className="cursor-pointer transition-transform duration-150"
                onMouseEnter={() => {
                  setHoveredIdx(idx);
                  setHoveredSubId(null);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePrimaryClick(opt, idx);
                }}
              >
                <path
                  d={pathD}
                  fill={fillColor}
                  stroke="var(--dial-wedge-stroke)"
                  strokeWidth={2.5}
                  style={{ transition: 'fill 120ms ease' }}
                />

                {isHovered && (
                  <path d={pathD} fill="url(#df-retro-hatch)" pointerEvents="none" />
                )}

                {opt.subOptions && opt.subOptions.length > 0 && (() => {
                  const dotPos = polarToCartesian(CX, CY, rOut - 10, centerAngle);
                  return (
                    <circle
                      cx={dotPos.x}
                      cy={dotPos.y}
                      r={3}
                      fill={isHovered ? '#ffffff' : accent}
                      opacity={isHovered ? 1 : 0.85}
                      pointerEvents="none"
                    />
                  );
                })()}

                <g
                  transform={`translate(${pos.x - 10}, ${pos.y - 19})`}
                  style={{ color: isHovered ? textColor : accent }}
                  pointerEvents="none"
                >
                  {renderIcon(opt.icon, 20, 2.4)}
                </g>

                <text
                  x={pos.x}
                  y={pos.y + 13}
                  textAnchor="middle"
                  fill={textColor}
                  fontSize={10.5}
                  fontWeight={700}
                  letterSpacing="0.05em"
                  pointerEvents="none"
                >
                  {opt.label.toUpperCase()}
                </text>
              </g>
            );
          })}

          {/* Outer Sub-Arc Petals */}
          {activeOpt && subArcGeometry.length > 0 && (
            <g className="df-sub-enter">
              {subArcGeometry.map(({ sub, a0, a1, pos }) => {
                const isSubHover = hoveredSubId === sub.id;
                const rOut = isSubHover ? S_OUT + 4 : S_OUT;
                const d = describeArcWedge(CX, CY, S_IN, rOut, a0, a1);
                const textFill = isSubHover ? '#18181b' : 'var(--dial-text)';
                const subFill = isSubHover ? '#fbbf24' : 'var(--dial-sub-fill)';

                return (
                  <g
                    key={sub.id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredSubId(sub.id)}
                    onMouseLeave={() => setHoveredSubId(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSubClick(activeOpt, sub);
                    }}
                  >
                    <path
                      d={d}
                      fill={subFill}
                      stroke="var(--dial-wedge-stroke)"
                      strokeWidth={2.4}
                      style={{ transition: 'fill 110ms ease' }}
                    />
                    <text
                      x={pos.x}
                      y={sub.hint ? pos.y - 1 : pos.y + 4}
                      textAnchor="middle"
                      fill={textFill}
                      fontSize={11}
                      fontWeight={700}
                      pointerEvents="none"
                    >
                      {sub.label.toUpperCase()}
                    </text>
                    {sub.hint && (
                      <text
                        x={pos.x}
                        y={pos.y + 13}
                        textAnchor="middle"
                        fill={isSubHover ? '#27272a' : 'var(--dial-text-dim)'}
                        fontSize={8.8}
                        fontWeight={500}
                        pointerEvents="none"
                      >
                        {sub.hint}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          )}

          {/* Center Rotary Hub */}
          <g pointerEvents="none">
            <circle
              cx={CX}
              cy={CY}
              r={HUB_R}
              fill="var(--dial-hub-fill)"
              stroke="#18181b"
              strokeWidth={3}
            />
            {retroTicks.map((t) => (
              <line
                key={t.deg}
                x1={t.p1.x}
                y1={t.p1.y}
                x2={t.p2.x}
                y2={t.p2.y}
                stroke={t.major ? '#fbbf24' : 'rgba(244,240,230,0.45)'}
                strokeWidth={t.major ? 1.8 : 1}
              />
            ))}

            {/* Hub Title (centered vertically without theme pill) */}
            <text
              x={CX}
              y={CY - 3}
              textAnchor="middle"
              fill="#fbbf24"
              fontSize={12.5}
              fontWeight={800}
              letterSpacing="0.07em"
            >
              {activeSub
                ? activeSub.label.toUpperCase()
                : activeOpt
                  ? activeOpt.label.toUpperCase()
                  : dial.badgeTitle}
            </text>

            {/* Hub Subtitle */}
            <text
              x={CX}
              y={CY + 16}
              textAnchor="middle"
              fill="#f4f0e6"
              fontSize={10}
              fontWeight={500}
            >
              {activeSub
                ? holdMode
                  ? 'Release to run'
                  : activeSub.hint || activeOpt?.label
                : activeOpt
                  ? activeOpt.subOptions?.length
                    ? 'Pick option ↗'
                    : holdMode
                      ? 'Release to run'
                      : activeOpt.hint || dial.badgeSubtitle
                  : holdMode
                    ? 'Release to close'
                    : dial.badgeSubtitle.length > 16
                      ? `${dial.badgeSubtitle.slice(0, 15)}…`
                      : dial.badgeSubtitle}
            </text>
          </g>
        </svg>
      </div>
    </div>
  );
};
