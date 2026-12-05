// The manifest of this workspace's local motion kit (docs/onboarding.md, "Local motion kit"): it names each component
// with its props schema and flags. `validate` imports it in Node, so it imports only from `@coreslopper/core/browser`
// and zod: no React, and no component. `index.ts` pairs the same names with their components.
import { defineMotionManifest } from '@coreslopper/core/browser';
import { z } from 'zod';

/** What a shot gives ExampleCard in `motion.local`. */
export const exampleCardProps = z.object({
  title: z.string().min(1),
  subtitle: z.string().optional(),
});

export default defineMotionManifest({
  // Used in a storyboard as `motion: { component: ExampleCard, local: { title: Hello } }`.
  ExampleCard: { props: exampleCardProps },
});
