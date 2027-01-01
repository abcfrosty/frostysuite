import React from 'react';
import Safe from './Safe';
import styles from './Broken.less';

const startAgain = () => {
    location.hash = '#/';
    location.reload();
};

// Around the whole app, for what nothing smaller caught. Nobody should sit in front of a gray window again.
const Broken = ({ children }: { children: React.ReactNode }) => (
    <Safe
        name={'The app'}
        fallback={() => (
            <div className={styles['broken']} role={'alert'}>
                <div className={styles['title']}>Something broke</div>
                <button className={styles['button']} autoFocus={true} onClick={startAgain}>Start again</button>
            </div>
        )}
    >
        {children}
    </Safe>
);

export default Broken;
