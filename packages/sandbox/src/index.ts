export { VirtualFS, normalizePath, PathError, LIMITS, type FileChange } from './vfs.js';
export {
  diffLines,
  toHunks,
  diffStats,
  unifiedPatch,
  parsePatch,
  type Hunk,
  type LineOp,
  type DiffStats,
} from './diff.js';
export { renderDiffHtml, escapeHtml } from './render-diff.js';
export { runChecks, formatProblems, type CheckResult, type Problem, type CheckOptions } from './check.js';
export {
  buildPreview,
  isPreviewMessage,
  PREVIEW_CSP,
  PREVIEW_SANDBOX,
  BRIDGE_TYPE,
  type PreviewResult,
  type PreviewMessage,
} from './preview.js';
export { findRefs, resolveLocal, isExternal } from './html.js';
