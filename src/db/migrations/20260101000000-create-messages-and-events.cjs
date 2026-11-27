'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('messages', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      message_id: { type: Sequelize.STRING(64), allowNull: false, unique: true },
      tenant_id: { type: Sequelize.STRING(64), allowNull: false },
      conversation_id: { type: Sequelize.STRING(64), allowNull: false },
      recipient: { type: Sequelize.STRING(20), allowNull: false },
      body: { type: Sequelize.TEXT, allowNull: false },
      status: {
        type: Sequelize.ENUM('QUEUED', 'SENT', 'DELIVERED', 'READ', 'FAILED'),
        allowNull: false,
        defaultValue: 'QUEUED',
      },
      version: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      sent_at: Sequelize.DATE,
      delivered_at: Sequelize.DATE,
      read_at: Sequelize.DATE,
      failed_at: Sequelize.DATE,
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('messages', ['tenant_id', 'conversation_id', 'id']);

    await queryInterface.createTable('webhook_events', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      event_id: { type: Sequelize.STRING(128), allowNull: false, unique: true },
      message_id: {
        type: Sequelize.STRING(64),
        allowNull: false,
        references: { model: 'messages', key: 'message_id' },
      },
      status: { type: Sequelize.ENUM('SENT', 'DELIVERED', 'READ', 'FAILED'), allowNull: false },
      occurred_at: { type: Sequelize.DATE, allowNull: false },
      raw_payload: { type: Sequelize.TEXT, allowNull: true },
      outcome: { type: Sequelize.ENUM('APPLIED', 'IGNORED_STALE', 'IGNORED_INVALID'), allowNull: true },
      state: { type: Sequelize.ENUM('PENDING', 'DONE', 'DEAD'), allowNull: false, defaultValue: 'PENDING' },
      last_error: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('webhook_events', ['message_id', 'occurred_at']);
    await queryInterface.addIndex('webhook_events', ['state']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('webhook_events');
    await queryInterface.dropTable('messages');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_webhook_events_status"');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_webhook_events_outcome"');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_webhook_events_state"');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_messages_status"');
  },
};
