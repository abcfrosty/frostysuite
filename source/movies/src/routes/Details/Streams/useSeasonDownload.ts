// Copyright (C) 2017-2026 Smart code 203358507

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCore } from 'stremio/core';
import useToast from 'stremio/common/Toast/useToast';

// The core answers a season download with one event, until then it is not offered again.
const useSeasonDownload = () => {
    const { t } = useTranslation();
    const core = useCore();
    const toast = useToast();
    const [pending, setPending] = useState(false);
    const start = useCallback(() => {
        setPending(true);
        toast.show({ type: 'info', title: t('CTX_DOWNLOAD_SEASON'), message: t('LOADING'), timeout: 4000 });
    }, [toast, t]);

    useEffect(() => {
        if (!pending) {
            return;
        }

        const onCoreEvent = (name: string) => {
            if (name === 'DownloadSeasonAdded') {
                setPending(false);
            }
        };
        const onCoreError = (source: CoreEvent) => {
            if (source.event === 'DownloadSeasonAdded') {
                setPending(false);
            }
        };

        core.on('event', onCoreEvent);
        core.on('error', onCoreError);
        return () => {
            core.off('event', onCoreEvent);
            core.off('error', onCoreError);
        };
    }, [core, pending]);

    return { pending, start };
};

export default useSeasonDownload;
