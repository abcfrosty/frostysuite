import parseStream, { isParsed } from './parse';

// This many are read at once without anyone noticing.
const AT_ONCE = 60;
const SLICE = 5;

const getUnread = (streams: MetaDetails['streams']) => {
    const unread = streams.flatMap(({ content }) => content.type === 'Ready' ? content.content.filter((stream) => !isParsed(stream)) : []);
    return unread.length > AT_ONCE ? unread : [];
};

// Reads the text of hundreds of streams in short slices, so the page keeps answering meanwhile.
const readStreams = (unread: Stream[], onDone: () => void) => {
    let index = 0;
    let timeout = 0;
    const next = () => {
        const end = performance.now() + SLICE;
        while (index < unread.length && performance.now() < end) {
            parseStream(unread[index++]);
        }
        if (index < unread.length) {
            timeout = window.setTimeout(next);
        } else {
            onDone();
        }
    };
    timeout = window.setTimeout(next);
    return () => window.clearTimeout(timeout);
};

export { getUnread };
export default readStreams;
