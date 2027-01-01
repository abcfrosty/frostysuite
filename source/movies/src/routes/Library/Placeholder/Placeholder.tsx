// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import Empty from 'stremio/glass/Empty';

const Placeholder = ({ model }: { model?: string }) => {
    const { t } = useTranslation();
    const unfinished = model === 'continue_watching';

    return (
        <Empty
            icon={unfinished ? 'play' : 'library'}
            title={unfinished ? 'Nothing to continue' : 'Nothing on your watchlist yet'}
            text={unfinished ? 'Anything you stop halfway waits here.' : 'Middle click any poster to put it here.'}
            action={{ label: t('LOG_IN'), href: '#/intro?form=login' }}
        />
    );
};

export default Placeholder;
