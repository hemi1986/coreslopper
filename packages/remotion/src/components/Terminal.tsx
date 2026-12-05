import type { ResolvedShot, StyleBible } from '@coreslopper/core';
import { terminalProps } from '@coreslopper/core/browser';
import type { CSSProperties } from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import {
  TERMINAL_CAMERA_ANCHOR,
  TERMINAL_CHARACTER_WIDTH,
  terminalCamera,
  terminalRows,
  terminalView,
  type TerminalRole,
  type TerminalRow,
  type TerminalView,
} from '../lib/terminal';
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
/** The rows the camera draws above its cursor line: more than a frame holds. */
const CAMERA_ROWS = 80;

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

interface LinesProps {
  rows: TerminalRow[];
  line: Omit<LineProps, 'row'>;
}

const Lines = ({ rows, line }: LinesProps) => rows.map((row, index) => <Line key={index} row={row} {...line} />);

/** The window with its title bar, over a backdrop unless it is an inset; the newest rows at its bottom once full. */
function Window({ rows, line, view, title, style, text }: LinesProps & { view: TerminalView; title?: string; style: StyleBible; text: CSSProperties }) {
  const { box, pad, fontSize, titleBar } = view;
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background:
          view.chrome === 'inset'
            ? undefined
            : `radial-gradient(circle at 50% 40%, ${style.palette.secondary}33, ${style.palette.background} 75%)`,
      }}
    >
      <div
        style={{
          position: 'absolute',
          ...box,
          ...text,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          background: SURFACE,
          borderRadius: Math.round(fontSize * 0.5),
          boxShadow: `0 ${pad}px ${pad * 3}px #000000aa`,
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
          <span style={{ marginLeft: fontSize * 0.6, fontSize: fontSize * 0.7 }}>{title}</span>
        </div>
        <div style={{ padding: pad }}>
          <Lines rows={rows.slice(-view.rows)} line={line} />
        </div>
      </div>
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
  const computed = new Map<number, TerminalRow[]>();
  const rowsAt = (at: number) => {
    const rows = computed.get(at) ?? terminalRows(recording, props, at / fps, view);
    computed.set(at, rows);
    return rows;
  };
  const rows = rowsAt(frame);
  const mono = style.typography.mono;
  const text: CSSProperties = {
    fontFamily: `'${mono?.family ?? 'JetBrains Mono'}', monospace`,
    fontWeight: mono?.weight,
    fontVariantLigatures: 'none',
    fontSize: view.fontSize,
  };
  const line = {
    colors: roleColors(style.palette.primary ?? TEXT),
    fontSize: view.fontSize,
    lineHeight: view.lineHeight,
    blink: Math.floor(frame / Math.max(1, Math.round(fps / 2))) % 2 === 0,
  };

  if (view.chrome !== 'none') {
    return <Window rows={rows} line={line} view={view} title={recording.title} style={style} text={text} />;
  }

  const camera = terminalCamera((at) => rowsAt(at).length, { frame, fps, view });
  const first = Math.max(0, Math.floor(camera.row) - CAMERA_ROWS);
  const top = height * TERMINAL_CAMERA_ANCHOR - (view.pad + (camera.row - first + 0.5) * view.lineHeight) * camera.scale;
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: SURFACE }}>
      <div
        style={{
          ...text,
          position: 'absolute',
          left: 0,
          top: 0,
          width,
          padding: view.pad,
          transformOrigin: '0 0',
          transform: `translate(${(width - width * camera.scale) / 2}px, ${top}px) scale(${camera.scale})`,
        }}
      >
        <Lines rows={rows.slice(first)} line={line} />
      </div>
    </div>
  );
}
