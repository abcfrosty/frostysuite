import React, { memo, useCallback, useState } from 'react';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import useLetterboxd from '../letterboxd/store';
import styles from './HomeEnd.less';

const LetterboxdDialog = React.lazy(() => import(/* webpackChunkName: "letterboxd" */ 'stremio/glass/letterboxd/LetterboxdDialog'));

type Props = {
    empty: boolean,
    online: boolean,
    onEdit: () => void,
};

// The quiet end of the page: what can be done with Home itself.
const HomeEnd = memo(({ empty, online, onEdit }: Props) => {
    const { data } = useLetterboxd();
    const [connecting, setConnecting] = useState(false);
    const connected = data.user !== null || data.export.length > 0;
    const close = useCallback(() => setConnecting(false), []);

    return (
        <React.Fragment>
            {
                empty ?
                    <div className={styles['empty']}>
                        <div className={styles['title']}>{online ? 'Nothing here yet' : 'You are offline'}</div>
                        <div className={styles['text']}>
                            {online ? 'All rows are off, or none of them has something to show. Edit Home brings them back.' : 'Home fills up again when the internet is back.'}
                        </div>
                    </div>
                    :
                    null
            }
            <div className={styles['end']}>
                <Button className={styles['link']} role={'button'} onClick={onEdit}>
                    <Icon className={styles['icon']} name={'edit'} />
                    Edit Home
                </Button>
                <Button className={styles['link']} href={'#/your-year'}>
                    <Icon className={styles['icon']} name={'calendar-outline'} />
                    Your year in movies
                </Button>
                <Button className={styles['link']} role={'button'} onClick={() => setConnecting(true)}>
                    <Icon className={styles['icon']} name={'star-outline'} />
                    {connected ? 'Letterboxd' : 'Connect Letterboxd'}
                </Button>
            </div>
            {connecting ? <React.Suspense fallback={null}><LetterboxdDialog onClose={close} /></React.Suspense> : null}
        </React.Fragment>
    );
});

HomeEnd.displayName = 'HomeEnd';

export default HomeEnd;
