// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useNavigate } = require('react-router');
const { useTranslate } = require('stremio/common');
const { default: toPath } = require('stremio-router/toPath');

const MANY = ['movie', 'series', 'tv', 'channel', 'other'];

const mapSelectableInputs = (library, t, navigate) => {
    const selectedType = library.selectable.types.find(({ selected }) => selected) || library.selectable.types.find(({ type }) => type === null);
    const typeChips = {
        options: library.selectable.types
            .map(({ type, deepLinks }) => ({
                value: deepLinks.library,
                label: type === null ? t.string('TYPE_ALL') : MANY.includes(type) ? t.string(`TYPE_${type}_PL`) : t.stringWithPrefix(type, 'TYPE_')
            })),
        selected: selectedType ? [selectedType.deepLinks.library] : [],
        onSelect: (value) => {
            navigate(toPath(value));
        }
    };
    const sortSelect = {
        options: library.selectable.sorts
            .map(({ sort, deepLinks }) => ({
                value: deepLinks.library,
                label: t.stringWithPrefix(sort.toUpperCase(), 'SORT_')
            })),
        value: library.selectable.sorts.find(({ selected }) => selected)?.deepLinks.library,
        onSelect: (value) => {
            navigate(toPath(value));
        }
    };
    return [typeChips, sortSelect, library.selectable.nextPage];
};

const useSelectableInputs = (library) => {
    const t = useTranslate();
    const navigate = useNavigate();
    const selectableInputs = React.useMemo(() => {
        return mapSelectableInputs(library, t, navigate);
    }, [library]);
    return selectableInputs;
};

module.exports = useSelectableInputs;
