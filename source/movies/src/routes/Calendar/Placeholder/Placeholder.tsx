// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import Empty from 'stremio/glass/Empty';

const Placeholder = () => {
    const { t } = useTranslation();

    return <Empty icon={'calendar-thin'} title={t('CALENDAR_NOT_LOGGED_IN')} text={'New episodes of the shows in your library, day by day.'} action={{ label: t('LOG_IN'), href: '#/intro?form=login' }} />;
};

export default Placeholder;
