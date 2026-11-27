require('dotenv').config({ quiet: true });

const env = process.env.NODE_ENV || 'development';

const settings = {
  username: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
  database: env === 'test'
    ? process.env.TEST_DB_NAME || 'messaging_webhook_test'
    : process.env.DB_NAME || 'messaging_webhook',
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 5432,
  dialect: 'postgres',
  logging: false,
  define: { underscored: true, timestamps: true },
};

module.exports = { development: settings, test: settings, production: settings };
