/** True once W3 has built the interface (the mounts, the test ids test and the proof read it). Kept in a file with no CSS or React import so the proof (run by tsx under node) can read it; CaptureDialog.tsx re-exports it. */
export const CAPTURE_UI_BUILT: boolean = true;
