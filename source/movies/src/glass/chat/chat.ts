import { useEffect, useState } from 'react';
import useCompanion, { companion } from 'stremio/glass/companion';

// The small Discord window (frostysuite/chat). It shows the two presses that share the film: call, share screen.

type Chat = {
    // Not everybody has it, so without it nothing about it is shown.
    here: boolean;
    sharing: boolean;
};

const NOBODY: Chat = { here: false, sharing: false };
const LOOK = 2000;

const useChat = (): Chat => {
    const running = useCompanion();
    const [chat, setChat] = useState(NOBODY);

    useEffect(() => {
        if (!running) {
            setChat(NOBODY);
            return;
        }
        let gone = false;
        const look = () => {
            if (document.hidden) return;
            // An older companion knows nothing of it.
            companion<Chat>('/chat').catch(() => NOBODY).then((next) => {
                if (!gone) setChat((now) => now.here === next.here && now.sharing === next.sharing ? now : next);
            });
        };
        look();
        const timer = setInterval(look, LOOK);
        return () => {
            gone = true;
            clearInterval(timer);
        };
    }, [running]);

    return chat;
};

// Opens it beside the film, or brings the open one back. Throws in plain words.
const openChat = () => companion<void>('/chat/share', {}).catch((error) => {
    throw error instanceof TypeError ? new Error('The companion does not answer. Close Movies and open it again.') : error;
});

export { openChat };
export default useChat;
