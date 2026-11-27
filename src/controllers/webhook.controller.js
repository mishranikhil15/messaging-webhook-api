const { HTTP_STATUS } = require('../utils/constants.js');
const { receiveWebhook } = require('../services/webhook.service.js');
const { sendSuccess } = require('../utils/response.js');

class WebhookController {
  static async receive(req, res, next) {
    try {
      const { duplicate, event } = await receiveWebhook(req.body, req.rawBody.toString());
      req.log.debug({ rawPayload: req.rawBody.toString() }, 'webhook raw payload');
      req.log.info(
        { eventId: event.eventId, messageId: event.messageId, duplicate, state: event.state },
        'webhook received',
      );
      sendSuccess(res, {
        eventId: event.eventId,
        messageId: event.messageId,
        duplicate,
        state: event.state,
        outcome: event.outcome,
      }, duplicate ? HTTP_STATUS.OK : HTTP_STATUS.ACCEPTED);
    } catch (error) {
      next(error);
    }
  }
}

module.exports = WebhookController;
