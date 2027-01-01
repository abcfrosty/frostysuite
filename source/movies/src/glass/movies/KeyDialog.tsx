import React from 'react';
import ModalDialog from 'stremio/components/ModalDialog';
import TmdbKey from './TmdbKey';
import styles from './Tmdb.less';

const KeyDialog = ({ onClose }: { onClose: () => void }) => (
    <ModalDialog title={'Get more out of it with TMDB'} onCloseRequest={onClose}>
        <div className={styles['dialog']}>
            <TmdbKey onSaved={onClose} />
        </div>
    </ModalDialog>
);

export default KeyDialog;
