# Scooby API on AWS CDK v2

## Photo originals

Deploy the reviewed `ScoobyApi` change set before the PWA. The stack adds a private S3 bucket and bucket policy and passes `SCOOBY_ORIGINALS` to the handlers. The bucket name must match the regional endpoint in the PWA’s connection policy. It is separate from the website. Public access is blocked, ACLs are disabled, HTTPS is required and versioning and S3-managed encryption are enabled. The bucket policy grants the existing execution role read and put access under `originals/`. Check both approved web origins after a domain change.

The authenticated `uploadOriginal` action signs a five-minute conditional PUT for a specific profile, digest, length and SHA-256 checksum. The browser uploads bytes directly. Gallery creation, replacement and `attachOriginal` verify S3 metadata before the DynamoDB write. Only a current non-deleted gallery version can request a two-minute signed GET using `format=original`, `id` and `version`. Treat signed URLs as credentials and keep them out of logs. Expired links require a fresh authenticated request.

Recovery requires both stores. Keep S3 objects and versions when restoring DynamoDB, including any blobs no longer linked after a replacement. For each restored album row with an original, verify that `originals/<profile ID>/<sha256>` has the expected size and SHA-256 checksum. Do not purge by age or last-access time. Several gallery records and recoverable snapshots can reference the same file. Restoring DynamoDB alone cannot recreate lost originals.

## Pet health and notifications

Deploy both handlers in `ScoobyApi` before the web release. The full history format includes pet care records. Authenticated POST actions use the same version and retry guards as milestones. No weight or photo migration is needed. Never log location samples, health data, push endpoints or signing material.

The independent `ScoobyReminders` stack bundles the Node.js sender with esbuild. EventBridge Scheduler invokes it daily at 09:00 in `America/Los_Angeles`. It queries active pets and reminder dates, claims each subscription once per Pacific date, drops expired subscriptions and allows retries after temporary failures. It has no write access to pet records. Notification text is fixed in the service worker. The encrypted payload contains only the target pet ID.

For an existing installation keep the signing key unchanged. For a new installation generate a VAPID pair with `generateVAPIDKeys()` from `web-push` in a trusted local process. Store the JSON object containing `publicKey` and `privateKey` directly in SSM Parameter Store at `/scooby/reminders/vapid` as a SecureString in us-west-2. Set only the public value in `web/src/pushKey.ts`. Avoid logging or committing the private key. A replacement pair requires devices to re-subscribe.

Synthesize both stacks with `bun run synth`. Review and deploy `ScoobyApi` and `ScoobyReminders` separately. Check the reminder schedule, trust policy and DynamoDB partition restrictions. Invoke the reminder function with `{"action":"verify"}` for a read-only test of the signing key and table queries. Only `{"action":"daily"}` can send alerts. Publish the hashed web assets, then the entry page and updated service worker, and verify both entry points after invalidation.

## API ownership

The personal AWS account in `us-west-2` has a live CloudFormation stack named `ScoobyApi`. On December 17, 2026 (Pacific time), CloudFormation imported all 15 existing resources from the template at `3a6d432`. The original table, function code and API identifiers were preserved. Stack termination protection is enabled. Do not repeat the import.

The initial template diff was empty. CloudFormation reported `IN_SYNC` for all 13 supported drift checks. The two integrations were compared directly using API Gateway. The legacy Terraform workspace was left unchanged and may retain old bindings. Never apply or destroy the old configuration against these resources.

## Local checks

From the repository root with Bun 1.4.5 and Node 24, run the following commands. No credentials are needed.

```sh
bun install --frozen-lockfile --ignore-scripts
bun audit
bun run build
bun run test
bun run synth
```

Inspect `cdk.out/ScoobyApi.template.json` and `cdk.out/ScoobyApi.assets.json`. The asset directory should contain only the Python handlers and helpers. Optionally validate the template locally with `cfn-lint -r us-west-2 -t cdk.out/ScoobyApi.template.json`. CI builds this assembly without publishing it.

## Ownership and inputs

These are the imported logical IDs. Preserve them when refactoring the CDK code.

| CDK logical IDs | Match in the existing account |
| --- | --- |
| `Weights` | `ScoobyTable`, on-demand, string partition key `name` and sort key `datetime` |
| `GetFunction`, `PostFunction` | The existing Python 3.13 functions ending in `-get` and `-post` |
| `GetInvoke`, `PostInvoke` | API Gateway invoke statements on the corresponding function policies |
| `Api`, `Cognito` | HTTP API `scooby-api` and its JWT authorizer `scooby-cognito` |
| `GetIntegration`, `PostIntegration` | Each function's AWS proxy integration, payload format 1.0 |
| `GetRoute`, `PostRoute`, `SessionRoute` | `GET /{name}`, `POST /{name}`, `POST /auth/session` |
| `Prod`, `ApiDomain`, `RootMapping` | Stage `prod`, regional `weights-api.doingcloudstuff.com`, empty-path mapping |

The Cognito pool and client, execution role and policies, regional ACM certificate, DNS alias and validation records stay under their current management. The PWA bucket, CloudFront distribution, website certificate and legacy Lambda archive bucket also stay outside this stack. Preserve the old archive for recovery. Future CDK releases use the bootstrap asset bucket. The old Terraform random name is now an explicit input.

Preserve the existing stack parameters on updates. Supply changed values privately. The stack has no application parameter defaults.

| Parameter | Source |
| --- | --- |
| `FunctionPrefix` | Existing shared function name prefix, without the final `-get` or `-post` |
| `ExecutionRoleArn` | Exact role ARN used by both functions. Verify access to the table and CloudWatch Logs |
| `CertificateArn` | Existing issued ACM certificate on the regional API domain in `us-west-2` |
| `UserPoolId`, `ClientId` | Lambda variables `SCOOBY_POOL`, `SCOOBY_CLIENT`. Check the authorizer issuer and audience agree |
| `AllowedSubjects`, `ProfileMap` | Exact `SCOOBY_SUBS` comma-separated list and `SCOOBY_PROFILES` JSON string from both functions |

Stop if the two functions disagree. The last two values use `NoEcho`. Keep all values, exports, inventories and backups out of Git, CI logs and shell history. Use a protected local parameters file or the console. Never paste member data into the template.

## Future releases

1. Verify the personal AWS identity and region. Read the live stack status, wait for any ongoing operation and back up the table, functions and API configuration privately. Check that the existing role, Cognito client and certificate still match the stack parameters.
2. Run the local checks above. For a read-only comparison with the deployed template, use `bunx --no-install cdk diff ScoobyApi --app cdk.out --method=template`. Review [CloudFormation drift](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-stack-drift.html) and check both integrations directly. Direct Lambda releases can change code without changing the template.
3. Review the change set before deploying the exact tested assembly. Investigate any replacement, deletion, change in authorizers or new IAM permissions. The retention policies preserve old objects on replacement and removal. They do not prevent replacement. Preserve termination protection.
4. After deployment verify the table identity, record counts, Lambda code hashes, TLS, DNS, authenticated read access and anonymous 401s on both data routes. Only the session endpoint should be public. Verify credentialed CORS and the throttles on `POST /auth/session`.
5. If a release fails, check rollback status and resource ownership before taking further action. Recover from a known working private release. Preserve newer readings. Never destroy this stack as a recovery step.

## Recovery checks

The CDK table enables deletion protection and [DynamoDB point-in-time recovery](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/PointInTimeRecovery_Howitworks.html) for 35 days. The window grows from the time recovery was enabled. Check the actual earliest and latest restorable times in the personal account in us-west-2. Recovery incurs ongoing storage charges. Stack termination protection and retention policies remain in place.

1. Verify the live table ARN and ID against the stack. Keep a private reference snapshot outside the repository. Use consistent, paginated reads and account for writes during the scan.
2. Restore a suitable point to a uniquely named, isolated on-demand table. Record the source ARN and temporary table ID from the restore response. Keep the production handlers on the original table.
3. Wait for the new table to become active. Check its ARN and ID against the restore response. Compare all keys and attribute values, including binary photos, and investigate differences relative to the chosen restore time.
4. For a drill, remove only the verified temporary table and confirm it is gone. Recheck the production table ID and both protections. For actual recovery, preserve all evidence and reconcile later writes before planning any cutover.

### Automated verification

Run `python -B -m unittest discover -s tests -p test_restore_drill.py` from the repository root with the test dependencies installed. CI runs these checks on every push. Moto simulates an on-demand backup and restore with synthetic data. Controlled clients test the point-in-time workflow, including refusals when protection, source data or target identity changes. These checks do not contact live AWS or measure the recovery time of the real table.

[The drill tool](../ops/restore_drill.py) also supports a separate, manual live drill for an authorized maintenance window. Run `python ops/restore_drill.py --help` to inspect the flags. Live mode requires `--live-drill`, `--expected-account` and `--source-table-id`. Verify these independently against the personal account and stack. It uses the default profile in us-west-2, creates a billable temporary copy of private data and reads the original files. No scheduled AWS job is installed.

Run on a trusted machine with a synchronized clock during a quiet period. The tool compares complete, consistent scans bracketing the restore point and aborts on drift. It checks the isolated table against the in-memory reference, including binary attributes, then streams each distinct S3 original and verifies its size and SHA-256 digest. It does not modify S3 or redirect traffic. On comparison failure it still removes the isolated copy after rechecking its identity. If interrupted or unable to confirm ownership, it can leave a temporary table. Record the printed target name privately and verify the table ID and restore source before manual cleanup. A drill is separate from disaster recovery, where the restored copy must be retained.

The December 18, 2026 drill verified every item, including binary data, against the pre-update snapshot. The temporary table was removed.

## Adoption record

The import used an [import-only CloudFormation change set](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/resource-import-new-stack.html), the existing CDK bootstrap bucket and a verified copy of the existing Lambda ZIP. CloudFormation added ownership tags. Lambda revision IDs changed during import, but code hashes and environment values matched. The table contents were compared before and after import. The existing IAM role, certificates, DNS, Cognito and PWA were left in place. See the [original one-time adoption guide](https://github.com/lousydropout/scooby-weight-tracker/blob/3a6d432/infra/README.md) for the procedure and Terraform state precautions.

### Family walks

Deploy `ScoobyReminders` before `ScoobyApi`, followed by the PWA. The reminders stack exports the delivery function name as `ScoobyReminders-Delivery`. The API stack imports it into the POST handler and grants the API execution role invocation access on that function. Remove the import before removing the export during a rollback. The existing daily schedule stays unchanged.

The authenticated walk status GET returns unexpired per-pet status. Heartbeats replace one record per walker and pet under `live#`. Expiration controls visibility, with no new table or scheduled cleanup. Walk subscriptions use distinct `walk-` keys under `push#devices`. Only start and stop dispatch asynchronous events. No route or measurement enters these events. Coordinates require explicit consent and are stored with exercise records. History exposes a flag and the authenticated `exerciseRoute` action retrieves an undeleted trail by pet, ID and version. Treat table backups as location-sensitive.
