const { Sequelize, DataTypes } = require('sequelize');
const { config } = require('../../config/env.js');
const defineMessage = require('./message.model.js');
const defineWebhookEvent = require('./webhookEvent.model.js');

const { database, username, password, ...options } = config.db;
const sequelize = new Sequelize(database, username, password, options);

const db = {
  Message: defineMessage(sequelize, DataTypes),
  WebhookEvent: defineWebhookEvent(sequelize, DataTypes),
};

Object.values(db).forEach((model) => model.associate?.(db));

db.sequelize = sequelize;
db.Sequelize = Sequelize;

module.exports = db;
