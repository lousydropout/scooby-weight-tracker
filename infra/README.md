# Adopting the existing Scooby API with AWS CDK v2

**Local synthesis only.** The live service in the personal AWS account in `us-west-2` has not been imported. Never use a first `cdk deploy` to adopt it. That requests creation of new resources, including a table with an existing name.

## Local checks

From the repository root with Node 24, run the following commands. No credentials are needed.

```sh
npm ci --ignore-scripts
npm audit
npm run build
npm test
npm run synth
```

Inspect `cdk.out/ScoobyApi.template.json` and `cdk.out/ScoobyApi.assets.json`. The asset directory should contain only the Python handlers and helpers. Optionally validate the template locally with `cfn-lint -r us-west-2 -t cdk.out/ScoobyApi.template.json`. CI builds this assembly without publishing it.

## Ownership and inputs

The 15 logical IDs below are the proposed import inventory. Verify identifiers against the live service and [CloudFormation's supported resource types](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/resource-import-supported-resources.html) at migration time.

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

Supply the following values privately when preparing the import. The stack has no application parameter defaults.

| Parameter | Source |
| --- | --- |
| `FunctionPrefix` | Existing shared function name prefix, without the final `-get` or `-post` |
| `ExecutionRoleArn` | Exact role ARN used by both functions. Verify access to the table and CloudWatch Logs |
| `CertificateArn` | Existing issued ACM certificate on the regional API domain in `us-west-2` |
| `UserPoolId`, `ClientId` | Lambda variables `SCOOBY_POOL`, `SCOOBY_CLIENT`. Check the authorizer issuer and audience agree |
| `AllowedSubjects`, `ProfileMap` | Exact `SCOOBY_SUBS` comma-separated list and `SCOOBY_PROFILES` JSON string from both functions |

Stop if the two functions disagree. The last two values use `NoEcho`. Keep all values, exports, inventories and backups out of Git, CI logs and shell history. Use a protected local parameters file or the console. Never paste member data into the template.

## Later adoption window

These steps change ownership of live resources. Schedule them separately from dependency updates and normal releases.

1. **Freeze changes and back up.** Verify the personal account and region, pause releases and lock the old Terraform Cloud workspace `doingcloudstuff/scooby`. Back up the workspace state, table, Lambda archives, execution policies, environment, API configuration, domain mapping and DNS privately. Record physical IDs, function revisions and code hashes. The last CDKTF snapshot is commit `6ae8a43`. Its AWS provider 4.66.1 rejects Python 3.13 during validation. Direct releases also added the authorizer and session route, so the old state alone is insufficient.
2. **Reconcile the template.** Check the inventory against live properties and any existing CloudFormation ownership. Verify CORS, auth scopes, throttles, Lambda permissions, billing, table protection and backups. Compare the staged Python files with the deployed archives. If properties differ, adjust the import template to match production first. Include no feature changes in the import.
3. **Prepare the assembly.** Verify the [CDK bootstrap environment](https://docs.aws.amazon.com/cdk/v2/guide/bootstrapping.html) in the selected account and region. Review any required bootstrap changes separately. Check the asset bucket, bootstrap version parameter and deployment roles. Publish only the reviewed assembly assets to the correct bootstrap bucket before relying on their keys for updates. Keep the original Lambda archives.
4. **Prepare an import-only change set.** Follow [AWS's new-stack import procedure](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/resource-import-new-stack.html) for stack `ScoobyApi` with the synthesized template and private parameters. Use the identifier names CloudFormation requests. The following read-only command lists them after the account and region have been verified.

   ```sh
   aws cloudformation get-template-summary --region us-west-2 \
     --template-body file://cdk.out/ScoobyApi.template.json \
     --query 'ResourceIdentifierSummaries'
   ```

5. **Review before execution.** Every change must be an import of the intended physical resource. Stop on unsupported identifiers, creations, updates, replacements or deletions. All 15 resources carry `Retain` on removal and replacement. Retention preserves an old resource but cannot prevent a proposed replacement. After approval, execute the import, wait for `IMPORT_COMPLETE` and verify stack termination protection is enabled. The CDK setting alone does not enable it on a manually created stack.
6. **Verify before releasing.** Run drift detection and compare properties manually for resources without full drift coverage. [CloudFormation import validation](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/import-resources-manually.html) does not check that every live property matches. Inspect a CDK diff and investigate every unexpected change. Confirm the table identity and record counts, Lambda revisions, TLS and DNS targets, unauthenticated 401 responses on both data routes, and authorized read-only history and gallery access. Only the session route should be public.
7. **Hand off ownership.** While Terraform remains frozen, reconcile the saved workspace inventory with the verified imported IDs. [Remove only the adopted bindings from Terraform state without destroying their objects](https://developer.hashicorp.com/terraform/language/state/remove) and retire their old definitions. Keep the workspace locked until the remaining external resources have a reviewed management plan. Never run the old stack against the imported resources.

If import fails, wait for rollback and inspect the actual owners and IDs. Keep both deployment paths frozen until reconciled. If a completed import needs reversing, use AWS's retained-resource removal procedure and verify each binding before restoring its prior management. Never destroy the production stack or overwrite newer weigh-ins as a rollback shortcut.
