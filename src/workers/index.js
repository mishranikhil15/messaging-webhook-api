const { startWebhookWorker } = require('./webhook.worker.js');

function startWorkers() {
  startWebhookWorker();
}

module.exports = { startWorkers };
