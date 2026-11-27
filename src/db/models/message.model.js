const { MESSAGE_STATUS } = require('../../utils/constants.js');

function defineMessage(sequelize, DataTypes) {
  const Message = sequelize.define('Message', {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    messageId: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    tenantId: { type: DataTypes.STRING(64), allowNull: false },
    conversationId: { type: DataTypes.STRING(64), allowNull: false },
    recipient: { type: DataTypes.STRING(20), allowNull: false },
    body: { type: DataTypes.TEXT, allowNull: false },
    status: {
      type: DataTypes.ENUM(Object.values(MESSAGE_STATUS)),
      allowNull: false,
      defaultValue: MESSAGE_STATUS.QUEUED,
    },
    version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    sentAt: { type: DataTypes.DATE, allowNull: true },
    deliveredAt: { type: DataTypes.DATE, allowNull: true },
    readAt: { type: DataTypes.DATE, allowNull: true },
    failedAt: { type: DataTypes.DATE, allowNull: true },
  }, {
    tableName: 'messages',
    timestamps: true,
    underscored: true,
    indexes: [{ fields: ['tenant_id', 'conversation_id', 'id'] }],
  });

  Message.associate = (models) => {
    Message.hasMany(models.WebhookEvent, { foreignKey: 'messageId', sourceKey: 'messageId', as: 'events' });
  };

  return Message;
}

module.exports = defineMessage;
