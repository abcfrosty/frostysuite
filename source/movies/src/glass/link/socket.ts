// A WebSocket that comes back by itself until it is closed.

type Handlers = {
    onOpen: () => void,
    onMessage: (message: any) => void,
    // Gone for the moment, the next try is already planned.
    onLost?: () => void,
};

export type LinkSocket = {
    // False when the line is down right now.
    send: (message: object) => boolean,
    close: () => void,
};

const SLOWEST = 8000;

const openSocket = (url: string, { onOpen, onMessage, onLost }: Handlers): LinkSocket => {
    let socket: WebSocket;
    let timer: ReturnType<typeof setTimeout>;
    let tries = 0;
    let closed = false;

    const connect = () => {
        socket = new WebSocket(url);
        socket.onopen = () => {
            tries = 0;
            onOpen();
        };
        socket.onmessage = ({ data }) => {
            if (closed) return;
            let message;
            try {
                message = JSON.parse(data);
            } catch {
                return;
            }
            onMessage(message);
        };
        socket.onclose = () => {
            if (closed) return;
            onLost?.();
            timer = setTimeout(connect, Math.min(SLOWEST, 500 * 2 ** tries++));
        };
    };
    connect();

    return {
        send: (message) => {
            if (socket.readyState !== WebSocket.OPEN) return false;
            socket.send(JSON.stringify(message));
            return true;
        },
        close: () => {
            closed = true;
            clearTimeout(timer);
            socket.close();
        },
    };
};

export default openSocket;
