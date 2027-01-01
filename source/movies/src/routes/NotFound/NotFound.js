// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { MainNavBars } = require('stremio/components');
const { default: Empty } = require('stremio/glass/Empty');
const styles = require('./styles');

const NotFound = () => (
    <MainNavBars className={styles['not-found-container']} route={'not_found'}>
        <Empty icon={'search'} title={'There is no such page'} action={{ label: 'Go Home', href: '#/' }} />
    </MainNavBars>
);

module.exports = NotFound;
