import React, { memo, useMemo } from 'react';
import useProfile from 'stremio/common/useProfile';
import useTranslate from 'stremio/common/useTranslate';
import { withCoreSuspender } from 'stremio/common/CoreSuspender';
import Button from 'stremio/components/Button';
import { getAddonCatalogs } from './addonLists';
import Drop from './Drop';
import styles from './AddonCatalogs.less';

const AddonCatalogs = memo(() => {
    const { addons } = useProfile() as Profile;
    const t = useTranslate();
    const catalogs = useMemo(() => getAddonCatalogs(addons as Addon[]), [addons]);
    const names = useMemo(() => [...new Set(catalogs.map(({ addon }) => addon))], [catalogs]);

    if (catalogs.length === 0) return null;
    return (
        <Drop label={'From your add-ons'} icon={'addons'} wide={true}>
            {() => names.map((name) => (
                <div key={name} className={styles['addon']}>
                    <div className={styles['name']}>{name}</div>
                    {catalogs.filter(({ addon }) => addon === name).map(({ href, name, type }) => (
                        <Button key={href} className={styles['catalog']} href={href}>{`${name} · ${t.stringWithPrefix(type, 'TYPE_')}`}</Button>
                    ))}
                </div>
            ))}
        </Drop>
    );
});

AddonCatalogs.displayName = 'AddonCatalogs';

export default withCoreSuspender(AddonCatalogs) as unknown as React.ComponentType;
