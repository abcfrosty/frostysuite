import React, { useCallback, useState } from 'react';
import classNames from 'classnames';
import { HexColorPicker } from 'react-colorful';
import Button from 'stremio/components/Button';
import styles from './ColorChoice.less';

type Props = {
    label: string,
    colors: string[],
    value: string,
    // Any color opens above the row instead of under it, so nothing moves.
    floating?: boolean,
    onPreview?: (hex: string) => void,
    onChange: (hex: string) => void,
};

const ColorChoice = ({ label, colors, value, floating = false, onPreview, onChange }: Props) => {
    const [custom, setCustom] = useState(false);
    const [picked, setPicked] = useState<string | null>(null);

    const onPick = useCallback((hex: string) => {
        setPicked(hex.toUpperCase());
        onPreview?.(hex.toUpperCase());
    }, [onPreview]);

    const onPickEnd = useCallback(() => {
        if (picked !== null) {
            onChange(picked);
            setPicked(null);
        }
    }, [picked, onChange]);

    const parts = (
        <>
            <div className={styles['swatches']} role={'radiogroup'} aria-label={label}>
                {colors.map((color) => (
                    <Button
                        key={color}
                        className={classNames(styles['swatch'], { [styles['selected']]: color === value })}
                        style={{ '--swatch': color }}
                        role={'radio'}
                        aria-checked={color === value}
                        title={color}
                        onClick={() => {
                            if (floating) setCustom(false);
                            onChange(color);
                        }}
                    />
                ))}
                <Button
                    className={classNames(styles['swatch'], styles['custom'], { [styles['selected']]: !colors.includes(value) })}
                    style={colors.includes(value) ? undefined : { '--swatch': value }}
                    aria-expanded={custom}
                    title={'Any color'}
                    onClick={() => setCustom((open) => !open)}
                />
            </div>
            {
                custom ?
                    <div className={styles['picker']} onPointerUp={onPickEnd} onKeyUp={onPickEnd} onBlur={onPickEnd}>
                        <HexColorPicker color={picked ?? value} onChange={onPick} />
                    </div>
                    :
                    null
            }
        </>
    );

    return floating ? <div className={styles['floating']}>{parts}</div> : parts;
};

export default ColorChoice;
