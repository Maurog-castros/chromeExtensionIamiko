// DeepSeek Harness 9e7a095561, packages/util/timeout. See LICENSE.deepseek.
// Chrome 116 uses a Promise executor and explicit disposal.
export class TimeoutReason extends Error {
    code;
    timeoutMs;
    name = 'TimeoutReason';
    constructor(code, timeoutMs) {
        super(`${code} after ${timeoutMs}ms`);
        this.code = code;
        this.timeoutMs = timeoutMs;
    }
}
export const MAX_TIMER_DELAY_MS = 2_147_483_647;
function assertTimerDelay(timeoutMs, name) {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_TIMER_DELAY_MS) {
        throw new Error(`${name} must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`);
    }
}
export function idleWatchdog(upstream, timeoutMs, code) {
    assertTimerDelay(timeoutMs, 'idleWatchdog timeoutMs');
    const timeout = new AbortController();
    const signal = upstream === undefined
        ? timeout.signal
        : AbortSignal.any([upstream, timeout.signal]);
    const reason = new TimeoutReason(code, timeoutMs);
    let timer;
    let outstanding = false;
    let disposed = false;
    const arm = () => {
        if (timer !== undefined)
            clearTimeout(timer);
        timer = setTimeout(() => {
            timeout.abort(reason);
        }, timeoutMs);
    };
    return {
        signal,
        async next(iterator) {
            if (disposed)
                throw new Error('idleWatchdog is disposed');
            if (outstanding)
                throw new Error('idleWatchdog next is already outstanding');
            outstanding = true;
            arm();
            let rejectExpired;
            const expired = new Promise((_, reject) => { rejectExpired = reject; });
            const onAbort = () => { rejectExpired(reason); };
            timeout.signal.addEventListener('abort', onAbort, { once: true });
            try {
                return await Promise.race([
                    iterator.next().finally(() => { timeout.signal.removeEventListener('abort', onAbort); }),
                    expired,
                ]);
            }
            finally {
                clearTimeout(timer);
                timer = undefined;
                outstanding = false;
            }
        },
        pulse() {
            if (disposed || !outstanding)
                return;
            arm();
        },
        dispose() {
            if (disposed)
                return;
            disposed = true;
            if (timer !== undefined)
                clearTimeout(timer);
            timer = undefined;
        },
    };
}
