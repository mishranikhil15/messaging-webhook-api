const { WEBHOOK_STATUSES, EVENT_OUTCOME, EVENT_STATE } = require('../../utils/constants.js');

function defineWebhookEvent(sequelize, DataTypes) {
  const WebhookEvent = sequelize.define('WebhookEvent', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    eventId: { type: DataTypes.STRING(128), allowNull: false, unique: true },
    messageId: { type: DataTypes.STRING(64), allowNull: false },
    status: { type: DataTypes.ENUM(WEBHOOK_STATUSES), allowNull: false },
    occurredAt: { type: DataTypes.DATE, allowNull: false },
    rawPayload: { type: DataTypes.TEXT, allowNull: true },
    outcome: { type: DataTypes.ENUM(Object.values(EVENT_OUTCOME)), allowNull: true },
    state: { type: DataTypes.ENUM(Object.values(EVENT_STATE)), allowNull: false, defaultValue: EVENT_STATE.PENDING },
    lastError: { type: DataTypes.TEXT, allowNull: true },
  }, {
    tableName: 'webhook_events',
    timestamps: true,
    underscored: true,
    indexes: [{ fields: ['message_id', 'occurred_at'] }, { fields: ['state'] }],
  });

  WebhookEvent.associate = (models) => {
    WebhookEvent.belongsTo(models.Message, { foreignKey: 'messageId', targetKey: 'messageId', as: 'message' });
  };

  return WebhookEvent;
}

module.exports = defineWebhookEvent;
