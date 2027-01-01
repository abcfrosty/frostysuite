// Starts the webpack dev server from the project root, whatever folder it is called from.
const path = require('path');

process.chdir(path.resolve(__dirname, '..'));
process.argv.push('serve', '--mode', 'development', '--config', 'scripts-glass/webpack.glass.js');
require(path.resolve('node_modules/webpack/bin/webpack.js'));
