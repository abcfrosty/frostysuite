// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import Empty from 'stremio/glass/Empty';

const AccessDeniedPlaceholder = () => {
    const { t } = useTranslation();

    return <Empty icon={'addons'} title={t('USER_PROFILES_ADDONS_ACCESS_DENIED')} />;
};

export default AccessDeniedPlaceholder;
