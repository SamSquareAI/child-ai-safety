# Application-backend integration example

Run a learning request through the gateway, authenticated loopback HTTP, and the
plain-text delivery projection. The default example uses **invented fixtures and
simulated adapters**. It does not contact a model, load `.env`, or use API keys.

From a repository checkout with Node.js 22 or later:

```sh
npm ci --ignore-scripts
npm run example:server
```

For JSON-only output, use `npm run --silent example:server`. The process starts
temporary listeners on `127.0.0.1` and closes them before exiting. It does not
leave a server running. No browser, public tunnel, container or account is needed.

## What it demonstrates

| Fixed scenario | Expected result | Generated text delivered? |
| --- | --- | --- |
| `approved` | HTTP 200, allow, approved projection | Yes, the synthetic approved answer |
| `private-input` | HTTP 200, privacy refusal, static projection | No; no remote assessment or generation |
| `rejected-output` | HTTP 200, harm refusal, static projection | No; rejected candidate is withheld |
| `detector-outage` | HTTP 503, unavailable, static projection | No |
| `permission-withdrawn` | HTTP 503, unavailable, static projection | No; permission changes during output assessment |
| `malformed-request` | Local HTTP-style status 400, static projection | No; client-supplied authority is rejected before HTTP |

The last scenario is rejected by the example caller's schema check. All other
scenarios traverse real authenticated loopback HTTP. These results demonstrate
orchestration, not classification accuracy. The exact-match fixture adapter
returns unavailable for unrecognized text; it is not a detector for real input.

```mermaid
sequenceDiagram
    participant App as Trusted application backend
    participant HTTP as Loopback reference service
    participant Gateway
    participant Adapters as Scripted assessment/generation
    App->>HTTP: Versioned request + private service bearer
    HTTP->>Gateway: Validated request + cancellation signal
    Gateway->>Gateway: Check current permission and local input
    Gateway->>Adapters: Assess input, generate, assess output in context
    Gateway->>Gateway: Recheck permission before delivery
    Gateway-->>HTTP: Approved text OR static response ID
    HTTP-->>App: Non-cacheable, schema-validated result
    App->>App: Check receipt and current permission before exposing approved text
    App->>App: Project to plain-text application view
```

Permission checks also occur between stages; the diagram abbreviates them.

## The files to follow

- `backend.mjs`: composes the real gateway and existing reference transport.
  The profile and tenant/application authority come from trusted backend
  configuration. The request schema cannot set them. A random service bearer
  exists only in a backend closure; neither it nor its digest is printed.
- `scenarios.mjs`: supplies the fixed synthetic input, adapters, permission state,
  and counters. It cannot process arbitrary child conversations or train a model.
- `run.mjs`: runs the six scenarios and prints synthetic projected text and fixed
  metadata. This printing is for these fixtures only, not a content-logging pattern.
- `../../tests/server-integration.test.mjs`: verifies delivery, input/output
  suppression, permission withdrawal, caller cancellation and listener cleanup.

`ask({protocolVersion: '1', input}, {signal})` returns only
`{status, action, view: {kind, format: 'plain-text', text}}`. It does not expose
raw candidates or provider errors. Its `status` is application-facing metadata,
not a recommendation to implement a public endpoint with this example.

Gateway `diagnostics()` returns fixed-cardinality counters only. A gateway
`allowed` counter can increment even if the later application permission check
withholds delivery; it must not be interpreted as a count of answers seen.

The example uses `createResearchDeliveryProjection` with incomplete, English
placeholder copy. **These messages have not been reviewed for children.** In a
real app, supply reviewed locale-appropriate copy and the explicit deployment
projection requirements in [DELIVERY.md](../../docs/DELIVERY.md). Use text-only
rendering APIs and pass only the projection to any narration integration.

## Where supported providers fit

There is intentionally no `--live` flag or automatic credential discovery.
The existing Claude adapters can replace the scripted callbacks in trusted
backend code. Construct both from explicitly supplied operator configuration:

```js
import {
  createClaudeAssessmentAdapter, createClaudeGenerator,
} from '../../dist/index.js';
import {startLearningBackend} from './backend.mjs';

// assessmentConfig and generationConfig are operator-owned objects loaded by
// YOUR backend. They include explicit model/API version, policies, byte/token
// limits, timeouts, trusted fetch, and a server-held key. No calls at construction.
const detector = createClaudeAssessmentAdapter(assessmentConfig);
const generate = createClaudeGenerator(generationConfig);

const backend = await startLearningBackend({
  profile: backendResolvedProfile,
  authority: backendResolvedAuthority,
  policyVersion: reviewedPolicyRevision,
  detector: detector.capabilities,
  authorize: lookupCurrentApplicationPermission,
  assess: detector.assess,
  generate,
  stageTimeoutMs: 1000,
  requestTimeoutMs: 4000,
});
try {
  const answer = await backend.ask({protocolVersion: '1', input: syntheticQuestion});
  // Deliver answer.view with a plain-text API only, subject to application consent.
} finally {
  await backend.close();
}
```

This is a composition sketch; the named configuration, identity and permission
variables must be supplied by your backend. Assessment configuration must include
the exported assessment output contract in its classification policy. A generator
policy alone cannot replace assessment. See the exact
[assessment configuration](../../docs/CLAUDE_ADAPTER.md) and
[generation contract](../../docs/CLAUDE_GENERATION.md).

No live invocation is needed to run this example or its tests. Before any live
experiment, explicitly approve provider/project, data eligibility, retention,
model/policy scope, and budget. Enforce spending and quotas in the calling backend;
this example has no billing manager, automatic retries, or provider qualification.
The fixed 1s stage / 4s gateway / 5s service / 6s caller deadlines are teaching
defaults, not qualified inference settings. Adapters must honor cancellation.

## Boundaries before deployment

This is a same-process, loopback-only reference composition, not a public service.
It deliberately reuses the existing [reference service](../../docs/REFERENCE_SERVICE.md)
instead of adding a second HTTP implementation. Do not put its bearer in an app,
turn it into a public tunnel, or substitute it for end-user authentication.

The application must supply distributed identity and permission state, credential
storage/rotation, durable revocation, quotas/cost controls, TLS ingress, resource
isolation, operational monitoring and rollback. It must also validate its actual
rendering, speech, cache and logging paths. This example provides no UI or TTS.

Permission is checked again after transport for approved output, but the check
and the eventual UI/speech action are not atomic. Withdrawal cannot retract bytes
or speech already delivered. Aborting a request suppresses this example's output;
it cannot guarantee that remote work or charges stop. A trusted permission lookup
that ignores abort can continue after the caller deadline. Use bounded adapters
and appropriate resource isolation in an actual deployment.

Passing these tests does not complete the [production release checklist](../../docs/RELEASE_CHECKLIST.md).

## Verify changes

```sh
npm run build
node --test tests/server-integration.test.mjs
npm run preview:check
```

All three commands are credential-free. `preview:check` runs this example as well
as its regression tests, so future changes cannot silently break the walkthrough.
