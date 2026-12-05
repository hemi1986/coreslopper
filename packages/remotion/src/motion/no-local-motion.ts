/**
 * What `@coreslopper/local-motion` and its manifest resolve to for a file the workspace does not have: a value of its
 * own, so that a file's `export default null` is not read as a missing file. `Symbol.for` holds also if a bundle
 * loads this module twice.
 */
export const NO_LOCAL_MOTION = Symbol.for('coreslopper.no-local-motion');
export default NO_LOCAL_MOTION;
