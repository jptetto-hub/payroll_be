# Production Integration Contracts

The application provides signed, replay-protected contracts for biometric
attendance and subscription billing. A provider or device connector must map
its native event into these contracts. Company users never receive integration
secrets; only the root vendor Super Admin can rotate or revoke them.

It also provides tenant-scoped outbound adapters for bank payments,
Zoho-style Books/Expense/People/Analytics sync and WhatsApp document delivery.
These are provider-neutral contracts, not a claim that a named provider or
government utility has accepted the integration.

## Outbound adapter configuration

Production secrets/configuration:

```dotenv
INTEGRATION_ALLOWED_HOSTS="api.bank.example,books.provider.example,graph.facebook.com"
INTEGRATION_REQUEST_TIMEOUT_MS=20000
DOCUMENT_STORAGE_DIR="/mnt/encrypted/payroll-documents"
```

- Use exact hostnames only; wildcards are not supported.
- `DOCUMENT_STORAGE_DIR` must be a persistent encrypted volume. The local
  development fallback must not be used in production.
- Provider bearer credentials are encrypted at rest and write-only in the
  API/UI.
- Every push carries an idempotency key and stores a bounded run result.
- Configure the connector as `CONFIGURING`, run preview/sandbox tests, record
  production acceptance evidence in the Admin Portal, mark its release gate
  Ready, activate the connector, then perform a monitored push.

Required evidence from the last 180 days:

| Gate | Required passed tests |
| --- | --- |
| Bank | `PROVIDER_FORMAT_ACCEPTANCE`, `IDEMPOTENCY`, `PAYMENT_RECONCILIATION` |
| Books/Expense/People/Analytics | `SANDBOX_SYNC`, `IDEMPOTENCY`, `DATA_RECONCILIATION` |
| WhatsApp | `TEMPLATE_APPROVAL`, `CONSENT_FLOW`, `DELIVERY_WEBHOOK` |

## Common signature

Send these headers:

```text
X-Payroll-Timestamp: <unix seconds or milliseconds>
X-Payroll-Event-Id: <provider-unique event id>
X-Payroll-Signature: sha256=<hex digest>
Content-Type: application/json
```

Calculate the digest from the exact request bytes:

```text
HMAC-SHA256(secret, timestamp + "." + eventId + "." + rawRequestBody)
```

Requests outside `INTEGRATION_WEBHOOK_MAX_SKEW_MS` are rejected. Event IDs are
stored with a unique constraint, so a retry cannot apply the same event twice.
Use a new event ID only for a genuinely new event, not for a retry.

## Biometric attendance

1. In the Admin Portal, load the company's Operations panel.
2. Rotate a biometric signing secret and copy it to the connector's secret
   store. The plaintext is shown once.
3. Complete duplicate, replay, incorrect-signature and attendance
   reconciliation tests.
4. Record the test report in the `BIOMETRIC_ATTENDANCE` release gate and mark
   it Ready. This is the only action that enables biometric mode.

Endpoint:

```text
POST /api/integrations/biometric/<company-slug>/punches
```

Body:

```json
{
  "punches": [
    {
      "employeeId": "00000000-0000-0000-0000-000000000000",
      "externalEventId": "device-7-event-102849",
      "deviceId": "factory-gate-7",
      "punchedAt": "2026-07-29T03:31:00.000Z",
      "direction": "IN",
      "rawPayload": { "deviceSequence": 102849 }
    }
  ]
}
```

The connector must translate the device's employee identifier to the tenant
employee UUID. Unknown or inactive employees reject the complete batch.
Duplicate punch event IDs are counted and ignored safely.

## Subscription billing

Set `BILLING_WEBHOOK_SECRET` in the API secret manager. Configure the selected
payment provider to send its events through a small adapter that produces this
contract:

```text
POST /api/platform-control/billing/webhooks/<provider-code>
```

Supported event types are `TRIAL_STARTED`, `SUBSCRIPTION_ACTIVATED`,
`PAYMENT_SUCCEEDED`, `PAYMENT_FAILED`, `SUBSCRIPTION_SUSPENDED`, and
`SUBSCRIPTION_CANCELLED`.

```json
{
  "eventType": "PAYMENT_SUCCEEDED",
  "companySlug": "example-company",
  "planCode": "STANDARD",
  "employeeLimit": 500,
  "currentPeriodStart": "2026-07-01T00:00:00.000Z",
  "currentPeriodEnd": "2026-07-31T23:59:59.000Z",
  "featureEntitlements": { "PAYROLL": true },
  "invoice": {
    "providerInvoiceId": "inv_102849",
    "invoiceNumber": "PAY-2026-102849",
    "currencyCode": "INR",
    "subtotalMinor": 100000,
    "taxMinor": 18000,
    "totalMinor": 118000,
    "status": "PAID",
    "issuedAt": "2026-07-01T00:00:00.000Z",
    "paidAt": "2026-07-01T00:02:14.000Z"
  }
}
```

Money uses integer minor units. The API stores an idempotent billing event,
updates the company subscription, stores invoice/tax totals, and writes an
immutable platform audit record. The `SUBSCRIPTION_BILLING` release gate must
be Ready before events are accepted.

The provider adapter must still be tested with the selected provider's signed
webhook, refund/cancellation behavior, GST invoice requirements, and payment
reconciliation. The generic contract does not claim provider certification.

## Bank and statutory filing

Approved-payroll-only encrypted bank files and direct provider-adapter
submission are available. The configured bank connector must remain inactive
until the `BANK_INTEGRATION` gate is Ready.

Form 16, Form 24Q, challan and statutory-bonus artifacts include validation
results, version metadata, checksum, maker-checker review and filing-reference
tracking. They remain `REVIEW_REQUIRED` until a qualified reviewer and the
current government utility accept them. A release gate is an authorization
record; it does not replace external certification or constitute a filed
return.

## WhatsApp documents

The document-delivery API accepts a tenant-owned HTTPS document reference,
employee recipient, consent reference, approved template and document
metadata. It records masked destination details and the bounded provider
response. Do not send sensitive documents from a temporary browser URL. Store
the final document in approved tenant-isolated storage and provide an expiring
provider-accessible URL or provider-native media identifier.

The application does not infer consent. The company must capture employee
consent and retain the reference supplied with each delivery.

## Zoho-style business integrations

`ZOHO_BOOKS`, `ZOHO_EXPENSE`, `ZOHO_PEOPLE` and `ZOHO_ANALYTICS` are connector
categories. The adapter sends authenticated HTTPS payloads and records sync
runs; provider-specific OAuth refresh, field mapping, rate limits, pagination,
webhooks and commercial agreements must be completed for the selected account
before activation. Configure separate credentials per company so tenant data
and settings cannot mix.
