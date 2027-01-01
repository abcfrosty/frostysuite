// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import useTranslate from 'stremio/common/useTranslate';
import type { MetaLinkGroup } from 'stremio/common/useMetaLinks';
import styles from './Credits.less';

type Props = {
    className?: string,
    groups: MetaLinkGroup[],
};

const Credits = ({ className, groups }: Props) => {
    const { t } = useTranslation();
    const { stringWithPrefix } = useTranslate();

    if (groups.length === 0) {
        return null;
    }

    return (
        <div className={classNames(className, styles['credits'])}>
            {
                groups.map(({ category, links }) => (
                    <div key={category} className={styles['group']}>
                        <div className={styles['label']}>{stringWithPrefix(category.toUpperCase(), 'LINKS_')}</div>
                        <div className={styles['links']}>
                            {
                                links.map(({ label, href }, index) => (
                                    <Button key={index} className={styles['link']} title={label} href={href}>{t(label)}</Button>
                                ))
                            }
                        </div>
                    </div>
                ))
            }
        </div>
    );
};

export default Credits;
