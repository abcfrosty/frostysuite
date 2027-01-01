import { useEffect, useState } from 'react';
import { COMPANION_URL, checkCompanion, companion } from '../companion';

// Everything here talks to the companion's /media part. The address of the video goes only to this PC.

type Ready = 'checking' | 'ready' | 'no-companion' | 'no-ffmpeg';

let ready: Ready = 'checking';

const checkReady = async (): Promise<Ready> => {
    if (!await checkCompanion()) return 'no-companion';
    try {
        return (await companion<{ ready: boolean }>('/media/status')).ready ? 'ready' : 'no-ffmpeg';
    } catch {
        return 'no-companion';
    }
};

// Asked when a part comes on screen, and only as long as the answer was not yes.
const useMediaReady = () => {
    const [value, setValue] = useState(ready);

    useEffect(() => {
        if (ready === 'ready') return;
        let gone = false;
        checkReady().then((result) => {
            ready = result;
            if (!gone) setValue(result);
        });
        return () => {
            gone = true;
        };
    }, []);

    return value;
};

const post = async (path: string, body: unknown, signal?: AbortSignal) => {
    const response = await fetch(`${COMPANION_URL}/media${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
    });
    if (!response.ok) throw new Error(await response.text() || 'The companion could not do that');
    return response;
};

const fetchPicture = async (url: string, timeMs: number, width: number, exact: boolean, signal: AbortSignal) => {
    const response = await post('/frame', { url, timeMs: Math.max(0, Math.round(timeMs)), width, exact }, signal);
    return URL.createObjectURL(await response.blob());
};

// For work that takes a while: one line of JSON at a time, the last one holds the result.
// Aborting it ends the work on the other side too.
const run = async <P, R>(path: string, body: unknown, signal: AbortSignal, onProgress: (progress: P) => void): Promise<R> => {
    const reader = (await post(path, body, signal)).body?.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    for (;;) {
        const { value, done } = await reader?.read() ?? { value: undefined, done: true };
        if (done) throw new Error('The companion stopped in the middle');
        text += value;
        const lines = text.split('\n');
        text = lines.pop() ?? '';
        for (const line of lines) {
            const message = JSON.parse(line);
            if (message.error) throw new Error(message.error);
            if (message.result) return message.result as R;
            onProgress(message as P);
        }
    }
};

export type { Ready };
export { fetchPicture, post, run, useMediaReady };
