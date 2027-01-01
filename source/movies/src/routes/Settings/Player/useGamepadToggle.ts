// Copyright (C) 2017-2026 Smart code 203358507

import { useMemo } from 'react';
import { useSettings } from 'stremio/common';

const useGamepadToggle = () => {
    const [settings, updateSettings] = useSettings();

    return useMemo(() => ({
        checked: settings.gamepadSupport,
        onClick: () => updateSettings({ gamepadSupport: !settings.gamepadSupport }),
    }), [settings.gamepadSupport, updateSettings]);
};

export default useGamepadToggle;
