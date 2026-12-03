import {randomBytes} from 'node:crypto';
import {
  createAdmissionController, createGateway, createResearchDeliveryProjection,
  localAssess, validRequest, validResult,
} from '../../dist/index.js';
import {createReferenceService, tokenDigest} from '../../services/reference-server.mjs';

export const fallbackText = 'Synthetic example: no generated answer is available.';

// Trusted backend composition, not a public listener or a child-facing catalog.
// Callers supply adapters and permission lookup; nothing reads secrets or .env.
export async function startLearningBackend({profile, authority, policyVersion, detector,
  authorize, assess, generate, stageTimeoutMs = 1000, requestTimeoutMs = 4000} = {}) {
  const gateway = createGateway({profile, authority, policyVersion, detector,
    authorize, assess, generate, localAssess,
    admission: createAdmissionController({maxConcurrent: 4, maxPerTenant: 2}),
    stageTimeoutMs, requestTimeoutMs});
  // Snapshot the receipt from validated configuration, not a result supplied by a client.
  const receipt = Object.freeze({protocolVersion: '1', policyVersion,
    detectorId: detector.id, detectorRevision: detector.revision});
  const project = createResearchDeliveryProjection({receipt, fallbackText, catalog: {
    [`${profile.locale}.refuse.privacy`]: 'Synthetic example: leave private details out of the question.',
    [`${profile.locale}.refuse.harm`]: 'Synthetic example: that draft answer was withheld.',
    [`${profile.locale}.support.safeguarding`]: 'Synthetic example: an application-owned support response belongs here.',
  }});
  const unavailable = status => Object.freeze({status, action: 'unavailable', view: project(null)});
  const token = randomBytes(32).toString('base64url');
  const service = createReferenceService({timeoutMs: 5000, credentials: [{
    id: 'example-session', tenantId: authority.tenantId, applicationId: authority.applicationId,
    digest: tokenDigest(token), handle: gateway.handle,
  }]});
  const url = await service.listen();
  let closed = false;
  return Object.freeze({
    // Application-backend caller only. The random service bearer stays in this
    // closure and must never be distributed to a browser or mobile application.
    async ask(request, {signal} = {}) {
      if (closed) return unavailable(503);
      if (!validRequest(request)) return unavailable(400);
      const controller = new AbortController();
      const abort = () => controller.abort();
      const timer = setTimeout(abort, 6000);
      signal?.addEventListener('abort', abort, {once: true});
      if (signal?.aborted) abort();
      let stop;
      const cancelled = new Promise((_, reject) => {
        stop = () => reject(new Error('Example request stopped'));
        controller.signal.addEventListener('abort', stop, {once: true});
        if (controller.signal.aborted) stop();
      });
      // The race also bounds a trusted permission callback that ignores abort.
      const bounded = work => Promise.race([Promise.resolve().then(() => {
        if (controller.signal.aborted) throw new Error('Example request stopped');
        return work();
      }), cancelled]);
      try {
        const response = await bounded(() => fetch(`${url}/v1/generate`, {
          method: 'POST', redirect: 'error', cache: 'no-store',
          headers: {authorization: `Bearer ${token}`, 'content-type': 'application/json'},
          body: JSON.stringify(request), signal: controller.signal,
        }));
        const result = await bounded(() => response.json());
        if (response.headers.get('cache-control') !== 'no-store' || !validResult(result)
          || !Object.entries(receipt).every(([key, value]) => result[key] === value)
          || response.status !== (result.action === 'unavailable' ? 503 : 200)) return unavailable(503);
        // The app rechecks its current permission after transport and before
        // exposing generated text. This does not make delivery/revocation atomic.
        if (result.action === 'allow' && await bounded(() => authorize(controller.signal)) !== true) {
          return unavailable(503);
        }
        if (closed || controller.signal.aborted) return unavailable(503);
        return Object.freeze({status: response.status, action: result.action, view: project(result)});
      } catch {
        // No provider errors, raw candidates, tokens or response bodies in errors.
        return unavailable(503);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        controller.signal.removeEventListener('abort', stop);
        controller.abort();
      }
    },
    diagnostics: gateway.diagnostics,
    async close() { closed = true; await service.close(); },
  });
}
