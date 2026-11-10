const crypto = require('crypto');
const { models } = require('../models');
const { enqueueJob } = require('../worker/backgroundWorker');
const { webhookSimulateSchema, validateBody } = require('../schemas/validationSchemas');

/**
 * Generates GitHub's X-Hub-Signature-256 HMAC header from raw request bytes.
 */
function computeHMACSignature(rawBody, secret) {
  const buf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody || '', 'utf8');
  const hex = crypto.createHmac('sha256', secret).update(buf).digest('hex');
  return `sha256=${hex}`;
}

/**
 * Performs constant-time verification of X-Hub-Signature-256 against raw request bytes.
 */
function verifyHMACSignature(rawBody, signatureHeader, secret) {
  if (!secret) return true;
  if (!signatureHeader || !String(signatureHeader).startsWith('sha256=')) {
    return false;
  }

  const expected = computeHMACSignature(rawBody, secret);
  const actualBuf = Buffer.from(String(signatureHeader), 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');

  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function createWebhooksController(cfg) {
  /**
   * POST /webhooks/github
   * 1. Read raw request bytes
   * 2. Verify HMAC-SHA256 signature
   * 3. Validate X-GitHub-Event & X-GitHub-Delivery headers
   * 4. Persist event with delivery_id idempotency guard
   * 5. Enqueue background processing job
   * 6. Respond quickly with 202 Accepted
   */
  async function handleGitHubWebhook(req, res, next) {
    try {
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : req.rawBody
        ? req.rawBody
        : Buffer.from(
            typeof req.body === 'string' ? req.body : JSON.stringify(req.body || ''),
            'utf8'
          );

      if (!rawBody || rawBody.length === 0) {
        return res.status(400).json({ detail: 'Empty or unreadable webhook payload' });
      }

      const sigHeader = req.get('X-Hub-Signature-256') || '';
      const eventType = req.get('X-GitHub-Event') || '';
      const deliveryID = req.get('X-GitHub-Delivery') || '';

      if (!verifyHMACSignature(rawBody, sigHeader, cfg.githubWebhookSecret)) {
        return res.status(401).json({
          detail: 'Invalid X-Hub-Signature-256 HMAC signature',
        });
      }

      if (!eventType || !deliveryID) {
        return res.status(400).json({
          detail: 'Missing X-GitHub-Event or X-GitHub-Delivery header',
        });
      }

      let parsedPayload;
      try {
        parsedPayload = JSON.parse(rawBody.toString('utf8'));
      } catch {
        return res.status(400).json({
          detail: 'Malformed JSON webhook payload',
          delivery_id: deliveryID,
        });
      }

      const existing = await models.GitHubEvent.findOne({
        where: { delivery_id: deliveryID },
      });
      if (existing) {
        return res.status(200).json({
          status: 'duplicate_ignored',
          idempotent: true,
          delivery_id: deliveryID,
          event_id: existing.id,
          message: 'Delivery ID already processed; duplicate state transition prevented.',
        });
      }

      const action = parsedPayload.action || 'triggered';
      const repoID = Number(parsedPayload.repo_id || 0) || 0;

      let ev;
      try {
        ev = await models.GitHubEvent.create({
          repo_id: repoID,
          event_type: eventType,
          delivery_id: deliveryID,
          action,
          payload_ref: rawBody.toString('utf8'),
          processed: false,
        });
      } catch {
        return res.status(200).json({
          status: 'duplicate_ignored',
          idempotent: true,
          delivery_id: deliveryID,
        });
      }

      const job = await enqueueJob('github.process_event', {
        event_id: ev.id,
        delivery_id: deliveryID,
        event_type: eventType,
      });

      return res.status(202).json({
        status: 'accepted',
        idempotent: false,
        signature_verified: true,
        delivery_id: deliveryID,
        event: ev,
        job,
      });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * POST /webhooks/github/simulate
   */
  async function simulateWebhook(req, res, next) {
    try {
      const parsed = validateBody(webhookSimulateSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: parsed.detail });
      }

      const body = parsed.data;
      let action = body.action;
      if (!action) {
        if (body.event_type === 'workflow_run') action = 'failed';
        else if (body.event_type === 'release') action = 'published';
        else action = 'opened';
      }

      let title = body.title;
      if (!title) {
        if (body.event_type === 'workflow_run') {
          title = 'CI Pipeline: integration-tests failed on main';
        } else if (body.event_type === 'pull_request') {
          title = 'feat(sync): add rate-limit retry headers on GitHub client';
        } else if (body.event_type === 'release') {
          title = 'v1.4.0 - Event-driven Developer Inbox & Analytics';
        } else {
          title = 'High-latency query detected on notifications feed';
        }
      }

      let deliveryID = `gh-deliv-${Date.now()}${Math.floor(Math.random() * 1000)}`;
      if (body.duplicate) {
        const lastEvent = await models.GitHubEvent.findOne({
          order: [['created_at', 'DESC']],
        });
        if (lastEvent) {
          deliveryID = lastEvent.delivery_id;
        }
      }

      const payloadMap = {
        repo_id: body.repo_id,
        action,
        title,
        timestamp: new Date().toISOString(),
      };
      const rawBytes = Buffer.from(JSON.stringify(payloadMap), 'utf8');
      const signature = computeHMACSignature(rawBytes, cfg.githubWebhookSecret);

      const existing = await models.GitHubEvent.findOne({
        where: { delivery_id: deliveryID },
      });
      if (existing) {
        return res.status(200).json({
          status: 'duplicate_ignored',
          idempotent: true,
          signature_verified: verifyHMACSignature(rawBytes, signature, cfg.githubWebhookSecret),
          signature,
          delivery_id: deliveryID,
          event: existing,
          message: 'Duplicate delivery ID detected! State was not duplicated.',
        });
      }

      const ev = await models.GitHubEvent.create({
        repo_id: body.repo_id,
        event_type: body.event_type,
        delivery_id: deliveryID,
        action,
        payload_ref: rawBytes.toString('utf8'),
        processed: false,
      });

      const job = await enqueueJob('github.process_event', {
        event_id: ev.id,
        delivery_id: deliveryID,
        event_type: body.event_type,
      });

      return res.status(202).json({
        status: 'accepted',
        idempotent: false,
        signature_verified: verifyHMACSignature(rawBytes, signature, cfg.githubWebhookSecret),
        signature,
        delivery_id: deliveryID,
        event: ev,
        job,
        message: 'Webhook signature verified, event persisted, and worker job enqueued.',
      });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * GET /webhooks/events
   */
  async function listWebhookEvents(req, res, next) {
    try {
      const events = await models.GitHubEvent.findAll({
        order: [['created_at', 'DESC']],
        limit: 30,
      });
      return res.status(200).json(events);
    } catch (err) {
      return next(err);
    }
  }

  return {
    handleGitHubWebhook,
    simulateWebhook,
    listWebhookEvents,
  };
}

module.exports = {
  computeHMACSignature,
  verifyHMACSignature,
  createWebhooksController,
};

