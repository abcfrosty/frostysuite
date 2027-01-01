import React from 'react';
import classNames from 'classnames';
import { Button, Slider } from 'stremio/components';
import useGlassPrefs, { SMALLEST_BAR } from 'stremio/glass/prefs';
import styles from './ScaleMenu.less';

export type Scale = 'contain' | 'cover' | 'fill';

const SCALES: { scale: Scale, name: string, text: string }[] = [
    { scale: 'contain', name: 'Whole picture', text: 'Nothing is cut off' },
    { scale: 'cover', name: 'Fill the screen', text: 'Cuts off the edges' },
    { scale: 'fill', name: 'Stretch', text: 'Changes the shape' },
];

type Props = {
    scale: Scale | null,
    onChange: (scale: Scale) => void,
    largestBar: number,
};

// How the picture sits on the screen. A small drawing says it faster than the words.
const PictureSize = ({ scale, onChange }: Omit<Props, 'largestBar'>) => (
    <React.Fragment>
        <div className={styles['title']}>Picture</div>
        <div className={styles['choices']}>
            {SCALES.map((choice) => (
                <Button key={choice.scale} className={classNames(styles['choice'], { [styles['selected']]: choice.scale === scale })} aria-pressed={choice.scale === scale} title={choice.text} onClick={() => onChange(choice.scale)}>
                    <div className={classNames(styles['screen'], styles[choice.scale])}><div className={styles['picture']} /></div>
                    <div className={styles['name']}>{choice.name}</div>
                </Button>
            ))}
        </div>
    </React.Fragment>
);

// The bar follows while the slider moves. This menu keeps its place meanwhile, so the slider stays under the mouse.
const ScaleMenu = ({ scale, onChange, largestBar }: Props) => {
    const [prefs, setPrefs] = useGlassPrefs();
    const barSize = Math.min(prefs.barSize, largestBar);
    const setBarSize = (size: number) => setPrefs({ barSize: size });
    return (
        <div className={styles['scale']}>
            <div className={styles['head']}>
                <div className={styles['title']}>Player bar</div>
                <div className={styles['value']}>{barSize}%</div>
                {barSize !== 100 ? <Button className={styles['reset']} onClick={() => setBarSize(100)}>Normal</Button> : null}
            </div>
            <Slider
                className={styles['slider']}
                value={barSize}
                minimumValue={SMALLEST_BAR}
                maximumValue={largestBar}
                stepValue={1}
                focusable={true}
                label={'Size of the player bar'}
                valueText={`${barSize}%`}
                onSlide={setBarSize}
                onComplete={setBarSize}
            />
            {scale !== null ? <PictureSize scale={scale} onChange={onChange} /> : null}
        </div>
    );
};

export default ScaleMenu;
