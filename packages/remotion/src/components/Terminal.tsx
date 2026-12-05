import type { ResolvedShot, StyleBible } from '@coreslopper/core';
import { terminalProps } from '@coreslopper/core/browser';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { TERMINAL_CHARACTER_WIDTH, terminalRows, terminalView, type TerminalRole, type TerminalRow } from '../lib/terminal';
import type { VideoProps } from '../types';

interface TerminalComponentProps {
  shot: ResolvedShot;
  recordings: VideoProps['terminalRecordings'];
  style: StyleBible;
  width: number;
  height: number;
}

/** The dark terminal surface and its text, whatever the palette. */
const SURFACE = '#0d1117';
const TITLE_BAR = '#161b22';
const TEXT = '#e6edf3';
const TITLE = '#8b949e';
const WINDOW_DOTS = ['#ff5f57', '#febc2e', '#28c840'];

const roleColors = (primary: string): Record<TerminalRole, string> => ({
  time: '#6e7681',
  prompt: primary,
  plain: TEXT,
  ok: '#3fb950',
  error: '#f85149',
  muted: '#8b949e',
});

interface LineProps {
  row: TerminalRow;
  colors: Record<TerminalRole, string>;
  fontSize: number;
  lineHeight: number;
  /** Whether a blinking cursor is in its visible half. */
  blink: boolean;
}

function Line({ row, colors, fontSize, lineHeight, blink }: LineProps) {
  const cursor = row.cursor === 'solid' || (row.cursor === 'blink' && blink);
  return (
    <div style={{ height: lineHeight, lineHeight: `${lineHeight}px`, whiteSpace: 'pre' }}>
      {row.spans.map((span, index) => (
        <span key={index} style={{ color: colors[span.role], fontWeight: span.role === 'prompt' ? 700 : undefined }}>
          {span.text}
        </span>
      ))}
      {row.cursor ? (
        <span
          style={{
            display: 'inline-block',
            width: fontSize * TERMINAL_CHARACTER_WIDTH,
            height: fontSize * 1.1,
            verticalAlign: 'middle',
            background: cursor ? TEXT : 'transparent',
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * A recorded terminal session, retimed: the shot's range of its recording as it types and scrolls, drawn in the style
 * bible's mono font without ligatures. Driven only by useCurrentFrame.
 */
export function Terminal({ shot, recordings, style, width, height }: TerminalComponentProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const props = terminalProps(shot);
  const recording = props ? recordings?.[props.recording] : undefined;
  // A render without its recording says so instead of showing an empty window.
  if (!props || !recording) throw new Error(`Shot "${shot.id}": the render has no terminal recording for its Terminal.`);

  const view = terminalView(props.layout, width, height);
  const rows = terminalRows(recording, props, frame / fps, { portrait: false, columns: view.columns });
  const mono = style.typography.mono;
  const { box, pad, fontSize, lineHeight, titleBar } = view;
  const line = {
    colors: roleColors(style.palette.primary),
    fontSize,
    lineHeight,
    blink: Math.floor(frame / Math.max(1, Math.round(fps / 2))) % 2 === 0,
  };

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: `radial-gradient(circle at 50% 40%, ${style.palette.secondary}33, ${style.palette.background} 75%)`,
      }}
    >
      <div
        style={{
          position: 'absolute',
          ...box,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          background: SURFACE,
          borderRadius: Math.round(fontSize * 0.5),
          boxShadow: `0 ${pad}px ${pad * 3}px #000000aa`,
          fontFamily: `'${mono?.family ?? 'JetBrains Mono'}', monospace`,
          fontWeight: mono?.weight,
          fontVariantLigatures: 'none',
          fontSize,
        }}
      >
        <div
          style={{
            flex: 'none',
            height: titleBar,
            display: 'flex',
            alignItems: 'center',
            gap: fontSize * 0.4,
            padding: `0 ${pad}px`,
            background: TITLE_BAR,
            color: TITLE,
            whiteSpace: 'pre',
          }}
        >
          {WINDOW_DOTS.map((color) => (
            <span key={color} style={{ width: fontSize * 0.55, height: fontSize * 0.55, borderRadius: '50%', background: color }} />
          ))}
          <span style={{ marginLeft: fontSize * 0.6, fontSize: fontSize * 0.7 }}>{recording.title}</span>
        </div>
        <div style={{ padding: pad }}>
          {rows.slice(-view.rows).map((row, index) => (
            <Line key={index} row={row} {...line} />
          ))}
        </div>
      </div>
    </div>
  );
}
