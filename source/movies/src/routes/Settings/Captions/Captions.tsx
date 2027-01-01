// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import { MultiselectMenu, Toggle } from 'stremio/components';
import CaptionEditor from 'stremio/glass/player/captions/CaptionEditor';
import CaptionPreview from 'stremio/glass/player/captions/CaptionPreview';
import useCaptionStyle from 'stremio/glass/player/captions/useCaptionStyle';
import type { CaptionStyle } from 'stremio/glass/player/captions/style';
import { Group, Row } from '../components';
import useCaptionOptions from './useCaptionOptions';
import styles from './Captions.less';

type Props = {
    profile: Profile,
};

const Captions = ({ profile }: Props) => {
    const { t } = useTranslation();
    const {
        subtitlesLanguageSelect,
        secondarySubtitlesLanguageSelect,
        subtitlesHideOtherLangsToggle,
        assSubtitlesStylingToggle,
    } = useCaptionOptions(profile);
    const [style, updateStyle] = useCaptionStyle();
    const [draft, setDraft] = React.useState<Partial<CaptionStyle>>({});
    React.useEffect(() => setDraft({}), [style]);
    const onPreview = React.useCallback((changes: Partial<CaptionStyle>) => {
        setDraft((draft) => ({ ...draft, ...changes }));
    }, []);

    return (
        <React.Fragment>
            <Group title={'Language'}>
                <Row rowId={'subLang'} label={'First choice'} description={'Turned on by itself when a video has it.'} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} {...subtitlesLanguageSelect} />
                </Row>
                <Row rowId={'secondarySubLang'} label={'Second choice'} description={'Used when the first is missing.'} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} {...secondarySubtitlesLanguageSelect} />
                </Row>
                <Row rowId={'subHideOtherLangs'} label={'Only show these languages'} description={'Leaves every other language out of the list in the player.'}>
                    <Toggle aria-label={t('SETTINGS_SUBTITLES_SHOW_ONLY_PREFERRED_LANGS')} {...subtitlesHideOtherLangsToggle} />
                </Row>
            </Group>
            <Group
                rowId={'captionStyle'}
                title={'Style'}
                description={'The same editor is in the player, under the captions button.'}
                padded={true}
                wide={true}
            >
                <div className={styles['style']}>
                    <div className={styles['pinned']}>
                        <CaptionPreview className={styles['preview']} style={{ ...style, ...draft }} />
                    </div>
                    <CaptionEditor className={styles['editor']} style={style} onPreview={onPreview} onChange={updateStyle} />
                </div>
            </Group>
            <Group title={'Special captions'}>
                <Row
                    rowId={'ass'}
                    label={t('SETTINGS_ASS_SUBTITLES_STYLING')}
                    description={'Some captions, mostly for anime, bring their own fonts, colors and places on the screen. Turn this off to use your style for them too.'}
                >
                    <Toggle aria-label={t('SETTINGS_ASS_SUBTITLES_STYLING')} {...assSubtitlesStylingToggle} />
                </Row>
            </Group>
        </React.Fragment>
    );
};

export default Captions;
