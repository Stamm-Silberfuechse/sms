// Touch devices open their on-screen keyboard when a field gets focus, which covers half the
// screen. Fields focus themselves only with a mouse or trackpad (desktop, tablet with a keyboard case).
export const autofocus = typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches === true
