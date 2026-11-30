/**
 * The prod kit: InkLyrics (the running lyrics, drawn by MusicVideo when the project has `ink-lyrics.yaml`) and the
 * in-picture text overlays NeonSign, BannerText, ConflictMarkers, DashedNumber, SpeechBubble, TicketType, InkStamp,
 * EndCard (`motion.props.overlay`). See packages/remotion/README.md ("Prod kit").
 */
export { InkLyrics, inkCues } from './InkLyrics';
export { BannerText, ConflictMarkers, DashedNumber, EndCard, InkStamp, NeonSign, SpeechBubble, TicketType } from './Overlays';
export type { OverlayProps } from './common';
