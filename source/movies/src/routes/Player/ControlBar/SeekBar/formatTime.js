// Copyright (C) 2017-2023 Smart code 203358507

const formatUnit = (value) => {
    return ('0' + value).slice(-1 * Math.max(value.toString().length, 2));
};

// Hours only show when there are any, or when the whole video (length) has them.
const formatTime = (time, length = 0) => {
    if (time === null || isNaN(time)) {
        return '--:--';
    }

    const hours = Math.floor(time / (1000 * 60 * 60));
    const minutes = Math.floor((time / (1000 * 60)) % 60);
    const seconds = Math.floor((time / 1000) % 60);
    return hours > 0 || length >= 1000 * 60 * 60 ?
        `${hours}:${formatUnit(minutes)}:${formatUnit(seconds)}`
        :
        `${minutes}:${formatUnit(seconds)}`;
};

module.exports = formatTime;
