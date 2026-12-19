import { join } from "node:path";
import {
  ArnFormat,
  CfnParameter,
  Fn,
  CfnResource,
  IgnoreMode,
  RemovalPolicy,
  Stack,
} from "aws-cdk-lib";
import * as apiGateway from "aws-cdk-lib/aws-apigatewayv2";
import { CfnTable } from "aws-cdk-lib/aws-dynamodb";
import { CfnFunction, CfnPermission } from "aws-cdk-lib/aws-lambda";
import { CfnBucket, CfnBucketPolicy } from "aws-cdk-lib/aws-s3";
import { Asset } from "aws-cdk-lib/aws-s3-assets";
import type { Construct } from "constructs";

const sessionKey = "POST /auth/session";

// This is an adoption template. See infra/README.md before importing any live
// resource. Explicit CloudFormation resources keep the import inventory small.
export class ScoobyStack extends Stack {
  constructor(scope: Construct, id: string) {
    super(scope, id, {
      env: { region: "us-west-2" },
      terminationProtection: true,
    });

    const parameter = (name: string, description: string, noEcho = false) =>
      new CfnParameter(this, name, {
        type: "String",
        description,
        minLength: 1,
        noEcho,
      }).valueAsString;
    const prefix = parameter(
      "FunctionPrefix",
      "Existing Lambda name without -get or -post",
    );
    const role = parameter(
      "ExecutionRoleArn",
      "Existing Lambda execution role ARN",
    );
    const cert = parameter(
      "CertificateArn",
      "Existing regional ACM certificate ARN for weights-api.doingcloudstuff.com",
    );
    const pool = parameter("UserPoolId", "Existing Cognito user pool ID");
    const client = parameter("ClientId", "Existing Cognito app client ID");
    const origins = [
      "https://scooby.doingcloudstuff.com",
      "https://www.scooby.doingcloudstuff.com",
    ];
    const originals = new CfnBucket(this, "Originals", {
      bucketName: "scooby-originals-doingcloudstuff-us-west-2",
      ownershipControls: {
        rules: [{ objectOwnership: "BucketOwnerEnforced" }],
      },
      publicAccessBlockConfiguration: {
        blockPublicAcls: true,
        blockPublicPolicy: true,
        ignorePublicAcls: true,
        restrictPublicBuckets: true,
      },
      versioningConfiguration: { status: "Enabled" },
      bucketEncryption: {
        serverSideEncryptionConfiguration: [
          { serverSideEncryptionByDefault: { sseAlgorithm: "AES256" } },
        ],
      },
      corsConfiguration: {
        corsRules: [
          {
            allowedMethods: ["GET", "PUT"],
            allowedOrigins: origins,
            allowedHeaders: [
              "content-type",
              "if-none-match",
              "x-amz-checksum-sha256",
              "cache-control",
              "pragma",
            ],
            maxAge: 600,
          },
        ],
      },
    });
    new CfnBucketPolicy(this, "OriginalsPolicy", {
      bucket: originals.ref,
      policyDocument: {
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Deny",
            Principal: "*",
            Action: "s3:*",
            Resource: [originals.attrArn, originals.attrArn + "/*"],
            Condition: { Bool: { "aws:SecureTransport": "false" } },
          },
          {
            Effect: "Allow",
            Principal: { AWS: role },
            Action: ["s3:GetObject", "s3:PutObject"],
            Resource: originals.attrArn + "/originals/*",
          },
        ],
      },
    });
    const delivery = Fn.importValue("ScoobyReminders-Delivery");
    new CfnPermission(this, "WalkDeliveryInvoke", {
      action: "lambda:InvokeFunction",
      functionName: delivery,
      principal: role,
    });
    const variables = {
      SCOOBY_ORIGINALS: originals.ref,
      SCOOBY_POOL: pool,
      SCOOBY_CLIENT: client,
      SCOOBY_SUBS: parameter(
        "AllowedSubjects",
        "Comma-separated approved subject IDs",
        true,
      ),
      SCOOBY_PROFILES: parameter(
        "ProfileMap",
        "JSON mapping subject IDs to tracker profiles",
        true,
      ),
    };

    new CfnTable(this, "Weights", {
      tableName: "ScoobyTable",
      billingMode: "PAY_PER_REQUEST",
      deletionProtectionEnabled: true,
      pointInTimeRecoverySpecification: {
        pointInTimeRecoveryEnabled: true,
        recoveryPeriodInDays: 35,
      },
      attributeDefinitions: [
        { attributeName: "name", attributeType: "S" },
        { attributeName: "datetime", attributeType: "S" },
      ],
      keySchema: [
        { attributeName: "name", keyType: "HASH" },
        { attributeName: "datetime", keyType: "RANGE" },
      ],
    });

    const code = new Asset(this, "Handlers", {
      path: join(import.meta.dirname, "..", "src"),
      ignoreMode: IgnoreMode.GIT,
      exclude: ["*", "!/*.py", "!/helpers/", "!/helpers/*.py"],
    });
    const api = new apiGateway.CfnApi(this, "Api", {
      name: "scooby-api",
      protocolType: "HTTP",
      corsConfiguration: {
        allowCredentials: true,
        allowHeaders: ["authorization", "content-type", "x-scooby"],
        allowMethods: ["GET", "POST", "OPTIONS"],
        allowOrigins: origins,
        maxAge: 600,
      },
    });
    const auth = new apiGateway.CfnAuthorizer(this, "Cognito", {
      apiId: api.ref,
      name: "scooby-cognito",
      authorizerType: "JWT",
      identitySource: ["$request.header.Authorization"],
      jwtConfiguration: {
        audience: [client],
        issuer: `https://cognito-idp.us-west-2.amazonaws.com/${pool}`,
      },
    });

    const handler = (name: "Get" | "Post") => {
      const entry = name.toLowerCase();
      const fn = new CfnFunction(this, name + "Function", {
        functionName: `${prefix}-${entry}`,
        code: { s3Bucket: code.s3BucketName, s3Key: code.s3ObjectKey },
        role,
        handler: `${entry}.handler`,
        runtime: "python3.13",
        architectures: ["x86_64"],
        memorySize: 128,
        timeout: 12,
        environment: {
          variables:
            entry === "post"
              ? { ...variables, WALK_DELIVERY: delivery }
              : variables,
        },
      });
      new CfnPermission(this, name + "Invoke", {
        action: "lambda:InvokeFunction",
        functionName: fn.ref,
        principal: "apigateway.amazonaws.com",
        sourceArn: this.formatArn({
          service: "execute-api",
          resource: api.ref,
          resourceName: "*/*",
          arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
        }),
      });
      const integration = new apiGateway.CfnIntegration(
        this,
        name + "Integration",
        {
          apiId: api.ref,
          integrationType: "AWS_PROXY",
          integrationMethod: "POST",
          integrationUri: this.formatArn({
            service: "apigateway",
            account: "lambda",
            resource: "path",
            resourceName: `2015-03-31/functions/${fn.attrArn}/invocations`,
            arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
          }),
          // The handlers expect v1 path fields and a Set-Cookie response header.
          payloadFormatVersion: "1.0",
          timeoutInMillis: 30000,
        },
      );
      const target = `integrations/${integration.ref}`;
      new apiGateway.CfnRoute(this, name + "Route", {
        apiId: api.ref,
        routeKey: `${name.toUpperCase()} /{name}`,
        authorizationType: "JWT",
        authorizerId: auth.ref,
        authorizationScopes: ["aws.cognito.signin.user.admin"],
        target,
      });
      return target;
    };

    handler("Get");
    const postTarget = handler("Post");
    const session = new apiGateway.CfnRoute(this, "SessionRoute", {
      apiId: api.ref,
      routeKey: sessionKey,
      authorizationType: "NONE",
      target: postTarget,
    });
    const stage = new apiGateway.CfnStage(this, "Prod", {
      apiId: api.ref,
      stageName: "prod",
      autoDeploy: true,
      routeSettings: {
        [sessionKey]: { ThrottlingBurstLimit: 10, ThrottlingRateLimit: 2 },
      },
    });
    stage.addResourceDependency(session);

    // The DNS alias and existing DNS-validated certificate stay outside this stack.
    const domain = new apiGateway.CfnDomainName(this, "ApiDomain", {
      domainName: "weights-api.doingcloudstuff.com",
      domainNameConfigurations: [
        {
          certificateArn: cert,
          endpointType: "REGIONAL",
          securityPolicy: "TLS_1_2",
        },
      ],
    });
    new apiGateway.CfnApiMapping(this, "RootMapping", {
      apiId: api.ref,
      domainName: domain.ref,
      stage: stage.ref,
    });

    // Protect imported resources during stack removal and replacement.
    for (const resource of this.node.findAll()) {
      if (resource instanceof CfnResource) {
        resource.applyRemovalPolicy(RemovalPolicy.RETAIN);
      }
    }
  }
}
