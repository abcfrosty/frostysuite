// Stremio's own webpack config, for this PC: plain http, and no offline cache. The files are here anyway, and
// that cache tells versions apart by Stremio's version number, so it would go on showing the old app after an update.
process.env.SERVICE_WORKER_DISABLED = 'true';
const fs = require('fs');
const path = require('path');
const webpack = require('webpack');
const base = require('../webpack.config.js');

// Our own version, next to Stremio's. It goes up with every release of Movies.
const version = fs.readFileSync(path.join(__dirname, 'version.txt'), 'utf8').trim();

module.exports = (env, argv) => {
    const config = base(env, argv);
    return {
        ...config,
        plugins: [
            ...config.plugins.filter((plugin) => plugin && plugin.constructor.name !== 'GenerateSW'),
            new webpack.DefinePlugin({ 'process.env.MOVIES_VERSION': JSON.stringify(version), 'process.env.MOVIES_BUILT': JSON.stringify(Date.now()) }),
        ],
        devServer: { ...config.devServer, server: 'http', host: '127.0.0.1', port: 8099 },
    };
};
