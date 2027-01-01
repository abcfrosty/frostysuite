// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import Empty from 'stremio/glass/Empty';

type Variant = 'login' | 'server';

type Props = {
    variant: Variant,
    onRetry?: () => void,
};

const Placeholder = ({ variant, onRetry }: Props) => {
    const { t } = useTranslation();

    return variant === 'login' ?
        <Empty icon={'download'} title={t('DOWNLOADER_NOT_LOGGED_IN')} text={t('NOT_LOGGED_IN_DOWNLOADS')} action={{ label: t('LOG_IN'), href: '#/intro?form=login' }} />
        :
        <Empty icon={'cloud-off'} title={t('SETTINGS_SERVER_UNAVAILABLE')} action={{ label: t('TRY_AGAIN'), onClick: onRetry }} />;
};

export type { Variant };

export default Placeholder;
