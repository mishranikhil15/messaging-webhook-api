const { Router } = require('express');
const MessageController = require('../controllers/message.controller.js');
const WebhookController = require('../controllers/webhook.controller.js');
const HealthController = require('../controllers/health.controller.js');
const { verifyWebhookSignature } = require('../middleware/webhookSignature.js');
const { requireTenant } = require('../middleware/tenant.js');
const { validateBody, validateQuery } = require('../middleware/validate.js');
const { createMessageSchema, webhookSchema, listQuerySchema } = require('../validators/schemas.js');

const router = Router();

router.get('/health', HealthController.health);

router.post('/api/v1/messages', requireTenant, validateBody(createMessageSchema), MessageController.create);
router.get('/api/v1/messages/:messageId', requireTenant, MessageController.get);
router.get('/api/v1/conversations/:conversationId/messages', requireTenant, validateQuery(listQuerySchema), MessageController.listByConversation);

router.post('/api/v1/webhooks/provider', verifyWebhookSignature, validateBody(webhookSchema), WebhookController.receive);

module.exports = router;
