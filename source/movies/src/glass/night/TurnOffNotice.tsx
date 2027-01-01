import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from 'stremio/components';
import { companion } from '../companion';
import styles from './TurnOffNotice.less';

// Stays until the time is up or somebody says no. Moving the mouse or a key already does, in the companion.
const TurnOffNotice = ({ onDone }: { onDone: () => void }) => {
    const [seconds, setSeconds] = useState<number | null>(null);

    useEffect(() => {
        const look = () => companion<{ seconds: number | null }>('/night/off').then(({ seconds }) => seconds === null ? onDone() : setSeconds(seconds), onDone);
        look();
        const timer = setInterval(look, 500);
        return () => clearInterval(timer);
    }, [onDone]);

    return seconds === null ? null : (
        <div className={styles['notice']} role={'alertdialog'} aria-label={'The PC turns off'}>
            <div className={styles['title']}>Good night</div>
            <div className={styles['text']}>Your PC turns off in {seconds} s. Move the mouse to keep it on.</div>
            <Button className={styles['button']} onClick={() => companion('/night/off/cancel', {}).finally(onDone)}>Keep it on</Button>
        </div>
    );
};

const show = () => {
    const place = document.createElement('div');
    document.body.appendChild(place);
    const root = createRoot(place);
    root.render(<TurnOffNotice onDone={() => setTimeout(() => {
        root.unmount();
        place.remove();
    })} />);
};

export default show;
