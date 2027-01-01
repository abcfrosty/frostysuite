import React, { useEffect, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { normalize } from '../text';
import styles from './FilterBar.less';

type Choice = { id: string, label: string, on: boolean };

type ChoicesProps = { options: Choice[], search?: string, onPick: (id: string) => void };

export const Choices = ({ options, search, onPick }: ChoicesProps) => {
    const [text, setText] = useState('');
    const shown = text.length > 0 ? options.filter(({ label }) => normalize(label).includes(normalize(text))) : options;
    return (
        <React.Fragment>
            {
                search ?
                    <input
                        className={styles['input']}
                        placeholder={search}
                        aria-label={search}
                        spellCheck={false}
                        value={text}
                        onChange={(event) => setText(event.currentTarget.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter' && shown.length > 0) onPick(shown[0].id);
                        }}
                    />
                    :
                    null
            }
            <div className={styles['choices']}>
                {shown.map(({ id, label, on }) => (
                    <Button key={id} className={classNames(styles['choice'], { [styles['on']]: on })} role={'button'} aria-pressed={on} onClick={() => onPick(id)}>{label}</Button>
                ))}
            </div>
        </React.Fragment>
    );
};

type RangeProps = { from: number | null, to: number | null, min: number, max: number, unit: string, onChange: (from: number | null, to: number | null) => void };

export const Range = ({ from, to, min, max, unit, onChange }: RangeProps) => {
    const [texts, setTexts] = useState(['', '']);
    useEffect(() => setTexts([`${from ?? ''}`, `${to ?? ''}`]), [from, to]);
    const commit = () => {
        const [a, b] = texts.map((text) => {
            const value = Math.round(Number(text));
            return text.trim() === '' || !Number.isFinite(value) ? null : Math.min(Math.max(value, min), max);
        });
        const [low, high] = a !== null && b !== null && a > b ? [b, a] : [a, b];
        if (low !== from || high !== to) onChange(low, high);
        else setTexts([`${from ?? ''}`, `${to ?? ''}`]);
    };
    const field = (index: number, label: string) => (
        <label className={styles['field']}>
            {label}
            <input
                className={styles['number']}
                inputMode={'numeric'}
                aria-label={`${label} ${unit}`}
                value={texts[index]}
                onChange={(event) => {
                    const { value } = event.currentTarget;
                    setTexts((before) => before.map((text, at) => at === index ? value.replace(/\D/g, '').slice(0, 4) : text));
                }}
                onBlur={commit}
                onKeyDown={(event) => event.key === 'Enter' && commit()}
            />
        </label>
    );
    return (
        <div className={styles['range']}>
            {field(0, 'From')}
            {field(1, 'to')}
            <span>{unit}</span>
        </div>
    );
};
