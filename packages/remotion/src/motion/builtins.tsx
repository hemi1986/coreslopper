import { BUILTIN_MOTION } from '@coreslopper/core/browser';
import { createContext, useContext, type ComponentType } from 'react';
import { GlitchBackdrop, Grid, LyricCard, ParticleField, Scanlines, TitleCard } from '../components/Backdrops';
import { ChatWindow } from '../components/ChatWindow';
import { KineticLyrics } from '../components/KineticLyrics';
import { LottieLayer } from '../components/LottieLayer';
import { NeonTorus } from '../components/NeonTorus';
import { Terminal } from '../components/Terminal';
import { VfxParticles } from '../components/VfxParticles';
import { BannerText, ConflictMarkers, DashedNumber, EndCard, InkStamp, NeonSign, SpeechBubble, TicketType } from '../prodkit';
import type { VideoProps } from '../types';
import { defineMotionComponents, type MotionComponentProps, type MotionRegistry } from './registry';

/** The episode's chat for ChatWindow, which is no part of the contract every component gets. */
export const ChatContext = createContext<VideoProps['chat']>(undefined);

/** The terminal recordings of the render, for Terminal. */
export const TerminalContext = createContext<VideoProps['terminalRecordings']>(undefined);

type BackdropComponent = ComponentType<
  Pick<MotionComponentProps, 'style' | 'energy' | 'beatProgress' | 'downbeat' | 'width' | 'height'> & { shotId: string }
>;

/** The backdrops take the shot's id instead of the shot. */
function backdrop(Backdrop: BackdropComponent) {
  return function BackdropEntry({ shot, style, energy, beatProgress, downbeat, width, height }: MotionComponentProps) {
    return (
      <Backdrop
        shotId={shot.id}
        style={style}
        energy={energy}
        beatProgress={beatProgress}
        downbeat={downbeat}
        width={width}
        height={height}
      />
    );
  };
}

function ChatWindowEntry({ shot, style, width, height }: MotionComponentProps) {
  return <ChatWindow shot={shot} chat={useContext(ChatContext)} style={style} width={width} height={height} />;
}

function TerminalEntry({ shot, style, width, height }: MotionComponentProps) {
  return <Terminal shot={shot} recordings={useContext(TerminalContext)} style={style} width={width} height={height} />;
}

/** The built-in components of `BUILTIN_MOTION`. */
export const BUILTIN_REGISTRY: MotionRegistry = defineMotionComponents(BUILTIN_MOTION, {
  TitleCard: backdrop(TitleCard),
  LyricCard: backdrop(LyricCard),
  GlitchBackdrop: backdrop(GlitchBackdrop),
  ParticleField: backdrop(ParticleField),
  Grid: backdrop(Grid),
  Scanlines,
  NeonTorus,
  ChatWindow: ChatWindowEntry,
  VfxParticles,
  LottieLayer,
  KineticLyrics,
  Terminal: TerminalEntry,
  NeonSign,
  BannerText,
  ConflictMarkers,
  DashedNumber,
  SpeechBubble,
  TicketType,
  InkStamp,
  EndCard,
});
