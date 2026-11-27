const { startWorkers } = require('./workers/index.js');
const { logger } = require('./utils/logger.js');

startWorkers();
logger.info('workers started');
