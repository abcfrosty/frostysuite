// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useNavigate } = require('react-router');
const { useProfile, useTranslate } = require('stremio/common');
const { getAddonCatalogs } = require('stremio/glass/movies/browse/addonLists');
const { default: toPath } = require('stremio-router/toPath');

const mapSelectableInputs = (discover, catalogs, t, navigate) => {
    const request = discover.selected?.request ?? null;
    const selectedCatalog = catalogs.find(({ transportUrl, type, id }) => request !== null && transportUrl === request.base && type === request.path.type && id === request.path.id);
    const catalogSelect = {
        id: 'catalog',
        label: t.string('CATALOG'),
        options: catalogs.map(({ href, name, type, addon }) => ({
            value: href,
            label: `${name} · ${t.stringWithPrefix(type, 'TYPE_')}`,
            description: addon,
            title: `${name} (${addon})`
        })),
        value: selectedCatalog?.href,
        title: request !== null
            ? () => selectedCatalog?.name ?? request.path.id
            :
            t.string('SELECT_CATALOG'),
        onSelect: (value) => {
            navigate(toPath(value));
        }
    };
    const extraSelects = discover.selectable.extra.map(({ name, isRequired, options }) => {
        const selectedExtra = options.find(({ selected }) => selected);
        return {
            id: `extra:${name}`,
            label: t.stringWithPrefix(name.toUpperCase(), '', name.charAt(0).toUpperCase() + name.slice(1)),
            active: typeof selectedExtra?.value === 'string',
            isRequired: isRequired,
            options: options.map(({ value, deepLinks }) => ({
                label: typeof value === 'string' ? t.string(value) : t.string('NONE'),
                default: value === null,
                value: JSON.stringify({
                    href: deepLinks.discover,
                    value
                })
            })),
            value: selectedExtra ? JSON.stringify({
                href: selectedExtra.deepLinks.discover,
                value: selectedExtra.value,
            }) : undefined,
            title: options.some(({ selected, value }) => selected && value === null) ?
                () => t.string(name.toUpperCase())
                : selectedExtra ? t.string(selectedExtra.value) : () => t.string(name.toUpperCase()),
            onSelect: (value) => {
                const { href } = JSON.parse(value);
                navigate(toPath(href));
            }
        };
    });
    return [[catalogSelect, ...extraSelects], discover.selectable.nextPage];
};

const useSelectableInputs = (discover) => {
    const t = useTranslate();
    const navigate = useNavigate();
    const { addons } = useProfile();
    const selectableInputs = React.useMemo(() => {
        return mapSelectableInputs(discover, getAddonCatalogs(addons), t, navigate);
    }, [discover.selected, discover.selectable, addons]);
    return selectableInputs;
};

module.exports = useSelectableInputs;
