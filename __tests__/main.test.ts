import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { afterAll, describe, expect, it } from "vitest";
import { ScoobyStack } from "../infra/stack.ts";

const outdir = mkdtempSync(join(tmpdir(), "scooby-synth-"));
afterAll(() => rmSync(outdir, { recursive: true, force: true }));
const app = new App({ outdir, analyticsReporting: false });
const stack = new ScoobyStack(app, "ScoobyApi");
const template = Template.fromStack(stack);
const { Resources: resources, Parameters: parameters } = template.toJSON();
const ref = (id: string) => ({ Ref: id });
const concat = (...parts: unknown[]) => ({ "Fn::Join": ["", parts] });
const target = (method: string) =>
  concat("integrations/", ref(method + "Integration"));
const methods = ["Get", "Post"] as const;

describe("Scooby API boundary", () => {
  it("exposes only the session route without a token", () => {
    template.resourceCountIs("AWS::ApiGatewayV2::Route", 3);
    template.resourceCountIs("AWS::ApiGatewayV2::Integration", 2);
    expect(resources.SessionRoute.Properties).toEqual({
      ApiId: ref("Api"),
      RouteKey: "POST /auth/session",
      AuthorizationType: "NONE",
      Target: target("Post"),
    });
  });
  it.each(methods)("requires a scoped JWT on %s", (method) => {
    expect(resources[method + "Route"].Properties).toEqual({
      ApiId: ref("Api"),
      RouteKey: method.toUpperCase() + " /{name}",
      AuthorizationType: "JWT",
      AuthorizerId: ref("Cognito"),
      AuthorizationScopes: ["aws.cognito.signin.user.admin"],
      Target: target(method),
    });
  });
  it.each(methods)(
    "uses the existing payload format when invoking %s",
    (method) => {
      expect(resources[method + "Integration"].Properties).toMatchObject({
        ApiId: ref("Api"),
        IntegrationType: "AWS_PROXY",
        IntegrationMethod: "POST",
        PayloadFormatVersion: "1.0",
        TimeoutInMillis: 30000,
        IntegrationUri: concat(
          "arn:",
          ref("AWS::Partition"),
          ":apigateway:us-west-2:lambda:path/2015-03-31/functions/",
          { "Fn::GetAtt": [method + "Function", "Arn"] },
          "/invocations",
        ),
      });
    },
  );
  it.each(methods)(
    "restricts %s invocation to this API and account",
    (method) => {
      expect(resources[method + "Invoke"].Properties).toEqual({
        Action: "lambda:InvokeFunction",
        FunctionName: ref(method + "Function"),
        Principal: "apigateway.amazonaws.com",
        SourceArn: concat(
          "arn:",
          ref("AWS::Partition"),
          ":execute-api:us-west-2:",
          ref("AWS::AccountId"),
          ":",
          ref("Api"),
          "/*/*",
        ),
      });
      template.resourceCountIs("AWS::Lambda::Permission", 3);
      template.resourceCountIs("AWS::Lambda::Url", 0);
    },
  );
  it("binds the authorizer to the same pool and client as the handlers", () => {
    expect(resources.Cognito.Properties).toMatchObject({
      ApiId: ref("Api"),
      AuthorizerType: "JWT",
      Name: "scooby-cognito",
      IdentitySource: ["$request.header.Authorization"],
      JwtConfiguration: {
        Audience: [ref("ClientId")],
        Issuer: concat(
          "https://cognito-idp.us-west-2.amazonaws.com/",
          ref("UserPoolId"),
        ),
      },
    });
  });
  it("limits credentialed CORS to the two Scooby HTTPS origins", () => {
    expect(resources.Api.Properties).toMatchObject({
      ProtocolType: "HTTP",
      Name: "scooby-api",
      CorsConfiguration: {
        AllowCredentials: true,
        MaxAge: 600,
        AllowHeaders: ["authorization", "content-type", "x-scooby"],
        AllowMethods: ["GET", "POST", "OPTIONS"],
        AllowOrigins: [
          "https://scooby.doingcloudstuff.com",
          "https://www.scooby.doingcloudstuff.com",
        ],
      },
    });
  });
  it("throttles public sign-in attempts after the session route exists", () => {
    expect(resources.Prod).toMatchObject({
      DependsOn: expect.arrayContaining(["SessionRoute"]),
      Properties: {
        StageName: "prod",
        ApiId: ref("Api"),
        AutoDeploy: true,
        RouteSettings: {
          "POST /auth/session": {
            ThrottlingRateLimit: 2,
            ThrottlingBurstLimit: 10,
          },
        },
      },
    });
  });
  it("maps the root of the existing regional TLS domain to prod", () => {
    expect(resources.ApiDomain.Properties).toMatchObject({
      DomainName: "weights-api.doingcloudstuff.com",
      DomainNameConfigurations: [
        {
          CertificateArn: ref("CertificateArn"),
          EndpointType: "REGIONAL",
          SecurityPolicy: "TLS_1_2",
        },
      ],
    });
    expect(resources.RootMapping.Properties).toEqual({
      ApiId: ref("Api"),
      DomainName: ref("ApiDomain"),
      Stage: ref("Prod"),
    });
  });
});

describe("Local synthesis and adoption", () => {
  it.each(methods)(
    "retains the %s function name, runtime, role and membership checks",
    (method) => {
      const op = method.toLowerCase();
      expect(resources[method + "Function"].Properties).toMatchObject({
        FunctionName: concat(ref("FunctionPrefix"), "-" + op),
        Runtime: "python3.13",
        Handler: op + ".handler",
        Timeout: 12,
        MemorySize: 128,
        Architectures: ["x86_64"],
        Role: ref("ExecutionRoleArn"),
        Environment: {
          Variables: {
            SCOOBY_POOL: ref("UserPoolId"),
            SCOOBY_CLIENT: ref("ClientId"),
            SCOOBY_PROFILES: ref("ProfileMap"),
            SCOOBY_SUBS: ref("AllowedSubjects"),
          },
        },
      });
    },
  );
  it("stages a single zip with only the handler sources at the expected paths", () => {
    const code = resources.GetFunction.Properties.Code;
    expect(resources.PostFunction.Properties.Code).toEqual(code);
    const assets = JSON.parse(
      readFileSync(join(outdir, "ScoobyApi.assets.json"), "utf8"),
    );
    const hash = code.S3Key.replace(/\.zip$/, "");
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    const source = assets.files[hash].source;
    expect(source.packaging).toBe("zip");
    const dir = join(outdir, source.path);
    const entries = readdirSync(dir, {
      recursive: true,
      withFileTypes: true,
    }).filter((d) => !d.isDirectory());
    const paths = entries
      .map((d) =>
        relative(dir, join(d.parentPath, d.name)).replaceAll("\\", "/"),
      )
      .sort();
    expect(paths).toEqual([
      "get.py",
      "helpers/__init__.py",
      "helpers/access.py",
      "helpers/album.py",
      "helpers/care.py",
      "helpers/diagnostics.py",
      "helpers/dynamodb.py",
      "helpers/milestones.py",
      "helpers/originals.py",
      "helpers/profiles.py",
      "helpers/records.py",
      "helpers/walks.py",
      "post.py",
    ]);
    for (const file of paths) {
      expect(readFileSync(join(dir, file))).toEqual(
        readFileSync(join(import.meta.dirname, "../src", file)),
      );
    }
  });
  it("requires the operator to supply membership and resource bindings at import", () => {
    for (const key of [
      "AllowedSubjects",
      "ProfileMap",
      "UserPoolId",
      "ClientId",
      "ExecutionRoleArn",
      "CertificateArn",
      "FunctionPrefix",
    ]) {
      expect(parameters[key]).toMatchObject({ Type: "String", MinLength: 1 });
      expect(parameters[key]).not.toHaveProperty("Default");
    }
    for (const key of ["AllowedSubjects", "ProfileMap"])
      expect(parameters[key].NoEcho).toBe(true);
  });
  it("keeps the existing table name, keys, and on-demand billing", () => {
    template.resourceCountIs("AWS::DynamoDB::Table", 1);
    expect(resources.Weights.Properties).toMatchObject({
      TableName: "ScoobyTable",
      BillingMode: "PAY_PER_REQUEST",
      AttributeDefinitions: [
        { AttributeName: "name", AttributeType: "S" },
        { AttributeName: "datetime", AttributeType: "S" },
      ],
      KeySchema: [
        { AttributeName: "name", KeyType: "HASH" },
        { AttributeName: "datetime", KeyType: "RANGE" },
      ],
    });
  });
  it("protects the live table against deletion and enables 35 days of recovery", () => {
    expect(resources.Weights.Properties).toMatchObject({
      DeletionProtectionEnabled: true,
      PointInTimeRecoverySpecification: {
        PointInTimeRecoveryEnabled: true,
        RecoveryPeriodInDays: 35,
      },
    });
  });
  it("sets retention policies for deletion and replacement", () => {
    expect(stack.terminationProtection).toBe(true);
    for (const resource of Object.values(resources)) {
      expect(resource).toMatchObject({
        DeletionPolicy: "Retain",
        UpdateReplacePolicy: "Retain",
      });
    }
  });
  it("keeps originals private, encrypted and versioned with scoped role access", () => {
    expect(resources.Originals.Properties).toMatchObject({
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      VersioningConfiguration: { Status: "Enabled" },
      BucketEncryption: {
        ServerSideEncryptionConfiguration: [
          { ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } },
        ],
      },
      CorsConfiguration: {
        CorsRules: [
          {
            AllowedMethods: ["GET", "PUT"],
            AllowedOrigins:
              resources.Api.Properties.CorsConfiguration.AllowOrigins,
          },
        ],
      },
    });
    expect(
      resources.OriginalsPolicy.Properties.PolicyDocument.Statement,
    ).toMatchObject([
      {
        Effect: "Deny",
        Condition: { Bool: { "aws:SecureTransport": "false" } },
      },
      {
        Effect: "Allow",
        Principal: { AWS: ref("ExecutionRoleArn") },
        Action: ["s3:GetObject", "s3:PutObject"],
      },
    ]);
  });
  it("does not create identities, issue certificates, or manage the PWA", () => {
    const countByType: Record<string, number> = {};
    for (const { Type } of Object.values(resources) as { Type: string }[]) {
      countByType[Type] = (countByType[Type] ?? 0) + 1;
    }
    expect(countByType).toEqual({
      "AWS::DynamoDB::Table": 1,
      "AWS::S3::Bucket": 1,
      "AWS::S3::BucketPolicy": 1,
      "AWS::Lambda::Function": 2,
      "AWS::Lambda::Permission": 3,
      "AWS::ApiGatewayV2::Api": 1,
      "AWS::ApiGatewayV2::Integration": 2,
      "AWS::ApiGatewayV2::Authorizer": 1,
      "AWS::ApiGatewayV2::Route": 3,
      "AWS::ApiGatewayV2::Stage": 1,
      "AWS::ApiGatewayV2::DomainName": 1,
      "AWS::ApiGatewayV2::ApiMapping": 1,
    });
  });
});

it("allows the API role to invoke only the imported walk delivery function", () => {
  const delivery = { "Fn::ImportValue": "ScoobyReminders-Delivery" };
  expect(resources.WalkDeliveryInvoke.Properties).toEqual({
    FunctionName: delivery,
    Action: "lambda:InvokeFunction",
    Principal: ref("ExecutionRoleArn"),
  });
  expect(
    resources.PostFunction.Properties.Environment.Variables.WALK_DELIVERY,
  ).toEqual(delivery);
  expect(
    resources.GetFunction.Properties.Environment.Variables.WALK_DELIVERY,
  ).toBeUndefined();
});
