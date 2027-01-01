import { useEffect, useState } from 'react';
import useStreamingServer from 'stremio/common/useStreamingServer';
import { usePlatform } from 'stremio/common/Platform';
import onPhone from './phone/here';

// Is it worth telling the person to install the streaming server? Not in the Windows app, which plays links by
// itself, not on a phone, which uses the PC at home (PhoneLayer tells when that is away), and not when the server does run and only turns this page away: installing it would change nothing.
const useServerMissing = () => {
    const { shell } = usePlatform();
    const server = useStreamingServer();
    const url: string | undefined = server.selected?.transportUrl;
    const failed = server.settings?.type === 'Err' && !shell.active && !onPhone;
    const [missing, setMissing] = useState(false);

    useEffect(() => {
        setMissing(false);
        if (!failed || !url) return;
        let current = true;
        fetch(new URL('/settings', url), { mode: 'no-cors', cache: 'no-store' })
            .catch(() => current && setMissing(true));
        return () => { current = false; };
    }, [failed, url]);

    return missing;
};

export default useServerMissing;
