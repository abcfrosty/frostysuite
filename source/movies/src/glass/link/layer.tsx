import React from 'react';
import { createRoot } from 'react-dom/client';
import Safe from '../Safe';
import LinkLayer from './LinkLayer';

let shown = false;

// Its own small place beside the app, so it stays when the player's menu closes or the film changes.
const showLayer = () => {
    if (shown) return;
    shown = true;
    const place = document.createElement('div');
    document.body.appendChild(place);
    createRoot(place).render(<Safe name={'The layer over the picture'}><LinkLayer /></Safe>);
};

export default showLayer;
