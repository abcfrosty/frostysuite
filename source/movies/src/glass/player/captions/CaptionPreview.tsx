import React from 'react';
import classNames from 'classnames';
import { getCaptionCss } from './style';
import type { CaptionStyle } from './style';
import styles from './CaptionPreview.less';

type Props = {
    className?: string,
    style: CaptionStyle,
    text?: string,
};

// A small 16:9 picture where captions have the same share of the height as in the player.
const CaptionPreview = ({ className, style, text = 'This is how captions look' }: Props) => (
    <div className={classNames(className, styles['preview'])} role={'img'} aria-label={'Caption preview'}>
        <div className={styles['caption-layer']} style={{ bottom: `${style.offset}%` }}>
            <div className={styles['caption']} style={getCaptionCss(style, 'cqmin')}>{text}</div>
        </div>
    </div>
);

export default CaptionPreview;
