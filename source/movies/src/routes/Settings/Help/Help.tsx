// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { usePlatform, useToast } from 'stremio/common';
import { Group, LinkRow, Row, RowButton } from '../components';
import styles from './Help.less';

// Two builds can have the same number while a version is being worked on. The time tells them apart.
const BUILT = new Date(Number(process.env.MOVIES_BUILT)).toLocaleString('en-US', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

type Props = {
    streamingServer: StreamingServer,
};

const Help = ({ streamingServer }: Props) => {
    const { t } = useTranslation();
    const { shell } = usePlatform();
    const toast = useToast();

    const versions = useMemo(() => {
        const settings = streamingServer?.settings?.type === 'Ready' ?
            streamingServer.settings.content as StreamingServerSettings : null;

        return [
            { id: 'vMovies', label: 'Movies', value: `${process.env.MOVIES_VERSION}, built ${BUILT}`, display: `${process.env.MOVIES_VERSION}, ${BUILT}` },
            { id: 'vApp', label: 'Based on Stremio', value: process.env.VERSION, display: process.env.VERSION },
            { id: 'vBuild', label: t('SETTINGS_BUILD_VERSION'), value: process.env.COMMIT_HASH, display: process.env.COMMIT_HASH?.slice(0, 13) },
            ...(settings?.serverVersion ? [{ id: 'vServer', label: t('SETTINGS_SERVER_VERSION'), value: settings.serverVersion, display: settings.serverVersion }] : []),
            ...(typeof shell.state.version === 'string' ? [{ id: 'vShell', label: t('SETTINGS_SHELL_VERSION'), value: shell.state.version, display: shell.state.version }] : []),
        ];
    }, [t, streamingServer?.settings, shell.state.version]);

    const onCopyDetails = useCallback(() => {
        navigator.clipboard.writeText(versions.map(({ label, value }) => `${label}: ${value}`).join('\n'));

        toast.show({
            type: 'success',
            title: t('SETTINGS_VERSIONS_COPIED'),
            timeout: 2500,
        });
    }, [versions, t, toast]);

    return (
        <React.Fragment>
            <Group title={t('SETTINGS_GROUP_HELP')}>
                <LinkRow label={'Movies on GitHub'} href={'https://github.com/abcfrosty/frostysuite'} />
                <LinkRow label={'Help with your Stremio account'} href={'https://stremio.zendesk.com/hc/en-us'} />
            </Group>
            <Group title={'About this app'}>
                {
                    versions.map(({ id, label, value, display }) => (
                        <Row key={id} rowId={id} label={label} variant={'thin'}>
                            <div className={styles['value']} title={value}>{display}</div>
                        </Row>
                    ))
                }
                <Row rowId={'copyDetails'} variant={'end'}>
                    <RowButton label={t('SETTINGS_COPY_DETAILS')} onClick={onCopyDetails} />
                </Row>
            </Group>
            <Group title={t('SETTINGS_GROUP_LEGAL')}>
                <LinkRow label={t('TERMS_OF_SERVICE')} href={'https://www.stremio.com/tos'} />
                <LinkRow label={t('PRIVACY_POLICY')} href={'https://www.stremio.com/privacy'} />
                <LinkRow label={'Source code of Movies'} href={'https://github.com/abcfrosty/frostysuite'} />
                <LinkRow label={'Source code of Stremio'} href={`https://github.com/stremio/stremio-web/tree/${process.env.COMMIT_HASH}`} />
                <LinkRow label={'Big Buck Bunny © 2008 Blender Foundation · CC BY 3.0'} href={'https://peach.blender.org/about/'} />
            </Group>
        </React.Fragment>
    );
};

export default Help;
