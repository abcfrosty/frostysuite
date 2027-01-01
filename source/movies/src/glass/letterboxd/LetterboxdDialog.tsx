import React from 'react';
import ModalDialog from 'stremio/components/ModalDialog';
import LetterboxdPanel from './LetterboxdPanel';
import styles from './LetterboxdDialog.less';

const LetterboxdDialog = ({ onClose }: { onClose: () => void }) => (
    <ModalDialog title={'Letterboxd'} onCloseRequest={onClose}>
        <LetterboxdPanel className={styles['panel']} />
    </ModalDialog>
);

export default LetterboxdDialog;
