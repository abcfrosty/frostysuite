import React from 'react';
import styles from './Tmdb.less';

// TMDB's terms ask for this sentence and one of their logos wherever their data is used:
// https://www.themoviedb.org/api-terms-of-use. The logo is shown from their own site and stays unchanged and small.
const LOGO = 'https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg';

const TmdbNotice = () => (
    <div className={styles['notice']}>
        <img className={styles['logo']} src={LOGO} alt={'TMDB'} loading={'lazy'} referrerPolicy={'no-referrer'} onError={(event) => event.currentTarget.style.display = 'none'} />
        <div>This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.</div>
    </div>
);

export default TmdbNotice;
