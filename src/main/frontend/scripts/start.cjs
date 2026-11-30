process.env.BABEL_ENV = 'development';
process.env.NODE_ENV = 'development';
require('react-scripts/config/env');

const configPath = require.resolve('react-scripts/config/webpackDevServer.config');
const createDevServerConfig = require('../config/webpackDevServer.cjs');
// CRA has no dev-server configuration hook; replace its factory only in this process.
require.cache[configPath].exports = createDevServerConfig;

require('react-scripts/scripts/start');
