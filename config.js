// ── Shared Constants ──────────────────────────────────────────────────────────

const MSG = {
    START_JOIN: 'START_JOIN',
    PAUSE: 'PAUSE',
    RESUME: 'RESUME',
    STOP: 'STOP',
    EXTRACT_LINKS: 'EXTRACT_LINKS',
    PROGRESS: 'PROGRESS',
    STATUS: 'STATUS',
    DONE: 'DONE',
    GET_STATE: 'GET_STATE',
};

const STATUS = {
    JOINED: 'joined',
    ALREADY_JOINED: 'already_joined',
    NOT_FOUND: 'not_found',
    PRIVATE: 'private',
    NSFW_GATE: 'nsfw_gate',
    ERROR: 'error',
    SKIPPED: 'skipped',
};

const STATE = {
    IDLE: 'IDLE',
    RUNNING: 'RUNNING',
    PAUSED: 'PAUSED',
};

// Delay ranges per speed tier  [minMs, maxMs]
const SPEED = {
    slow: { min: 7000, max: 14000, label: 'Slow (7-14s)' },
    normal: { min: 4000, max: 8000, label: 'Normal (4-8s)' },
    fast: { min: 2000, max: 4500, label: 'Fast (2-4.5s)' },
};

const MAX_PER_SESSION = 100; // soft cap; user can override
