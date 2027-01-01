import React, { useCallback, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import GlassIcon from 'stremio/glass/icons';
import useGlassPrefs, { DEFAULT_PREFS } from 'stremio/glass/prefs';
import { MAX_PRESETS, cleanPresets, formatSpeed } from '../speed';
import styles from './SpeedPresets.less';

type Props = {
    className?: string,
    // The speed that "add" keeps, in the player the one playing now.
    speed: number,
    selected?: number | null,
    alwaysEditing?: boolean,
    onSelect?: (speed: number) => void,
};

const SpeedPresets = ({ className, speed, selected = null, alwaysEditing = false, onSelect }: Props) => {
    const [prefs, updatePrefs] = useGlassPrefs();
    const [editingOn, setEditingOn] = useState(false);
    const editing = alwaysEditing || editingOn;
    const presets = cleanPresets(prefs.speedPresets);
    const known = presets.includes(speed);
    const full = presets.length >= MAX_PRESETS;

    const save = useCallback((speeds: number[]) => {
        updatePrefs({ speedPresets: cleanPresets(speeds) });
    }, [updatePrefs]);

    return (
        <div className={classNames(className, styles['speed-presets'])}>
            {presets.map((preset) => (
                <Button
                    key={preset}
                    className={classNames(styles['preset'], { [styles['selected']]: preset === selected && !editing, [styles['editing']]: editing })}
                    aria-pressed={editing ? undefined : preset === selected}
                    title={editing ? `Remove ${formatSpeed(preset)}` : formatSpeed(preset)}
                    onClick={() => editing ? save(presets.filter((value) => value !== preset)) : onSelect?.(preset)}
                >
                    {formatSpeed(preset)}
                    {editing ? <GlassIcon name={'close'} /> : null}
                </Button>
            ))}
            {
                known ?
                    null
                    :
                    <Button className={styles['tool']} title={full ? `${MAX_PRESETS} speeds at most` : `Keep ${formatSpeed(speed)}`} disabled={full} onClick={full ? undefined : () => save([...presets, speed])}>
                        <GlassIcon name={'add'} />
                    </Button>
            }
            {
                editing ?
                    <Button className={styles['tool']} title={'Standard speeds'} onClick={() => save(DEFAULT_PREFS.speedPresets)}>
                        <GlassIcon name={'reset'} />
                    </Button>
                    :
                    null
            }
            {
                alwaysEditing ?
                    null
                    :
                    <Button className={classNames(styles['tool'], { [styles['on']]: editing })} title={editing ? 'Done' : 'Change these speeds'} aria-pressed={editing} onClick={() => setEditingOn(!editingOn)}>
                        <GlassIcon name={editing ? 'check' : 'edit'} />
                    </Button>
            }
        </div>
    );
};

export default SpeedPresets;
