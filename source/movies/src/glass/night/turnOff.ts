import { companion } from '../companion';

// Ends the evening. The companion counts down, so it also works when this page is gone by then.
const turnOffPc = async () => {
    try {
        await companion('/night/off/start', {});
        (await import('./TurnOffNotice')).default();
    } catch (error) {
        console.error('The PC stays on', error);
    }
};

export default turnOffPc;
