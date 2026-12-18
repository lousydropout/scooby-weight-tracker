import { Construct } from "constructs";
import {
  App,
  TerraformStack,
  CloudBackend,
  NamedCloudWorkspace,
  AssetType,
  TerraformAsset,
  TerraformOutput,
  TerraformVariable,
} from "cdktf";
import { AwsProvider } from "@cdktf/provider-aws/lib/provider";
import { ArchiveProvider } from "@cdktf/provider-archive/lib/provider";
import { S3Bucket } from "@cdktf/provider-aws/lib/s3-bucket";
import { RandomProvider } from "@cdktf/provider-random/lib/provider";
import { Pet } from "@cdktf/provider-random/lib/pet";
import { IamRolePolicyAttachment } from "@cdktf/provider-aws/lib/iam-role-policy-attachment";
import { IamRole } from "@cdktf/provider-aws/lib/iam-role";
import { S3Object } from "@cdktf/provider-aws/lib/s3-object";
import { LambdaFunction } from "@cdktf/provider-aws/lib/lambda-function";
import { DynamodbTable } from "@cdktf/provider-aws/lib/dynamodb-table";
import { IamPolicy } from "@cdktf/provider-aws/lib/iam-policy";
import {
  Apigatewayv2Api,
  Apigatewayv2ApiConfig,
} from "@cdktf/provider-aws/lib/apigatewayv2-api";
import { LambdaPermission } from "@cdktf/provider-aws/lib/lambda-permission";
import { Apigatewayv2Authorizer } from "@cdktf/provider-aws/lib/apigatewayv2-authorizer";
import { Apigatewayv2Route } from "@cdktf/provider-aws/lib/apigatewayv2-route";
import { Apigatewayv2Integration } from "@cdktf/provider-aws/lib/apigatewayv2-integration";
import { Apigatewayv2Stage } from "@cdktf/provider-aws/lib/apigatewayv2-stage";
import { DataAwsRoute53Zone } from "@cdktf/provider-aws/lib/data-aws-route53-zone";
import { Apigatewayv2DomainName } from "@cdktf/provider-aws/lib/apigatewayv2-domain-name";
import { AcmCertificate } from "@cdktf/provider-aws/lib/acm-certificate";
import { AcmCertificateValidation } from "@cdktf/provider-aws/lib/acm-certificate-validation";
import { Route53Record } from "@cdktf/provider-aws/lib/route53-record";
import { Apigatewayv2ApiMapping } from "@cdktf/provider-aws/lib/apigatewayv2-api-mapping";

interface LambdaFunctionConfig {
  runtime: string;
  stageName: string;
  version: string;
}

const assumeRolePolicy = JSON.stringify({
  Version: "2012-10-17",
  Statement: [
    {
      Action: "sts:AssumeRole",
      Principal: {
        Service: "lambda.amazonaws.com",
      },
      Effect: "Allow",
      Sid: "",
    },
  ],
});

class MyStack extends TerraformStack {
  constructor(scope: Construct, id: string, config: LambdaFunctionConfig) {
    super(scope, id);

    // archive provider
    new ArchiveProvider(this, "archive-provider");

    // random
    new RandomProvider(this, "random");
    const pet = new Pet(this, "random-name", { length: 2 });

    // aws resources
    new AwsProvider(this, "provider", { region: "us-west-2" });

    // Route 53
    const zone = new DataAwsRoute53Zone(this, "doingcloustuffZone", {
      name: "doingcloudstuff.com",
    });

    // dynamodb
    const scoobyTable = new DynamodbTable(this, "scooby-table", {
      name: "ScoobyTable",
      hashKey: "name",
      rangeKey: "datetime",
      billingMode: "PAY_PER_REQUEST",
      attribute: [
        { name: "name", type: "S" },
        { name: "datetime", type: "S" },
      ],
    });

    // s3 bucket
    const bucket = new S3Bucket(this, "bucket", {
      bucket: "scooby-app-bucket",
    });

    // Create Lambda executable
    const asset = new TerraformAsset(this, "lambda-asset", {
      path: "./src/",
      type: AssetType.ARCHIVE, // if left empty it infers directory and file
    });

    // Upload Lambda zip file to newly created S3 bucket
    const lambdaArchive = new S3Object(this, "lambda-archive", {
      bucket: bucket.bucket,
      key: `${config.version}/${asset.fileName}`,
      source: asset.path, // returns a posix path
    });

    // Create Lambda role
    const role = new IamRole(this, "lambda-exec", {
      name: `learn-cdktf-${id}-${pet.id}`,
      assumeRolePolicy,
    });

    // Add execution role for lambda to write to CloudWatch logs
    const lambdaPolicy = new IamPolicy(this, "lambda-permission", {
      policy: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Action: [
              "logs:CreateLogGroup",
              "logs:CreateLogStream",
              "logs:PutLogEvents",
            ],
            Resource: "*",
          },
          {
            Effect: "Allow",
            Action: ["dynamodb:*"],
            Resource: scoobyTable.arn,
          },
        ],
      }),
    });
    new IamRolePolicyAttachment(this, "lambda-managed-policy", {
      policyArn: lambdaPolicy.arn,
      role: role.name,
    });

    // The invitation-only pool and client are provisioned by ops/provision_auth.py.
    const pool = new TerraformVariable(this, "scooby_pool", { type: "string" });
    const client = new TerraformVariable(this, "scooby_client", { type: "string" });
    const subjects = new TerraformVariable(this, "scooby_subs", {
      type: "string",
      sensitive: true,
      description: "Comma-separated Cognito subjects permitted to access Scooby",
    });
    const profiles = new TerraformVariable(this, "scooby_profiles", {
      type: "string",
      sensitive: true,
      description: "JSON object mapping allowed Cognito subjects to their default tracker",
    });
    profiles.overrideLogicalId("scooby_profiles");
    pool.overrideLogicalId("scooby_pool");
    client.overrideLogicalId("scooby_client");
    subjects.overrideLogicalId("scooby_subs");
    const environment = {
      variables: {
        SCOOBY_POOL: pool.stringValue,
        SCOOBY_CLIENT: client.stringValue,
        SCOOBY_SUBS: subjects.stringValue,
        SCOOBY_PROFILES: profiles.stringValue,
      },
    };

    // Create Lambda function
    const weightGet = new LambdaFunction(this, "weightGet", {
      functionName: `${id}-${pet.id}-get`,
      s3Bucket: bucket.bucket,
      s3Key: lambdaArchive.key,
      handler: "get.handler",
      runtime: config.runtime,
      environment,
      timeout: 12,
      sourceCodeHash: asset.assetHash,
      role: role.arn,
    });

    const weightPost = new LambdaFunction(this, "weightPost", {
      functionName: `${id}-${pet.id}-post`,
      s3Bucket: bucket.bucket,
      s3Key: lambdaArchive.key,
      handler: "post.handler",
      runtime: config.runtime,
      environment,
      timeout: 12,
      sourceCodeHash: asset.assetHash,
      role: role.arn,
    });

    // Create and configure API gateway
    const apiConfig: Apigatewayv2ApiConfig = {
      name: "scooby-api",
      protocolType: "HTTP",
      corsConfiguration: {
        allowCredentials: true,
        allowHeaders: ["authorization", "content-type", "x-scooby"],
        allowMethods: ["GET", "POST", "OPTIONS"],
        allowOrigins: [
          "https://scooby.doingcloudstuff.com",
          "https://www.scooby.doingcloudstuff.com",
        ],
        maxAge: 600,
      },
    };
    const api = new Apigatewayv2Api(this, "api-gw", apiConfig);

    const authorizer = new Apigatewayv2Authorizer(this, "scoobyCognito", {
      apiId: api.id,
      name: "scooby-cognito",
      authorizerType: "JWT",
      identitySources: ["$request.header.Authorization"],
      jwtConfiguration: {
        audience: [client.stringValue],
        issuer: `https://cognito-idp.us-west-2.amazonaws.com/${pool.stringValue}`,
      },
    });
    authorizer.overrideLogicalId("scooby_cognito");
    const privateRoute = {
      authorizationType: "JWT",
      authorizerId: authorizer.id,
      authorizationScopes: ["aws.cognito.signin.user.admin"],
    };

    // GET /{name}
    new LambdaPermission(this, "apigw-lambda-get", {
      functionName: weightGet.functionName,
      action: "lambda:InvokeFunction",
      principal: "apigateway.amazonaws.com",
      sourceArn: `${api.executionArn}/*/*`,
    });
    const integrationGet = new Apigatewayv2Integration(this, "integrationGet", {
      apiId: api.id,
      integrationType: "AWS_PROXY",
      integrationUri: weightGet.invokeArn,
      integrationMethod: "POST",
    });
    new Apigatewayv2Route(this, "routeGet", {
      apiId: api.id,
      ...privateRoute,
      routeKey: "GET /{name}",
      target: `integrations/${integrationGet.id}`,
    });

    // POST /{name}
    new LambdaPermission(this, "apigw-lambda-post", {
      functionName: weightPost.functionName,
      action: "lambda:InvokeFunction",
      principal: "apigateway.amazonaws.com",
      sourceArn: `${api.executionArn}/*/*`,
    });
    const integrationPost = new Apigatewayv2Integration(
      this,
      "integrationPost",
      {
        apiId: api.id,
        integrationType: "AWS_PROXY",
        integrationUri: weightPost.invokeArn,
        integrationMethod: "POST",
      }
    );
    new Apigatewayv2Route(this, "routePost", {
      apiId: api.id,
      ...privateRoute,
      routeKey: "POST /{name}",
      target: `integrations/${integrationPost.id}`,
    });

    const sessionRoute = new Apigatewayv2Route(this, "routeSession", {
      apiId: api.id,
      routeKey: "POST /auth/session",
      authorizationType: "NONE",
      target: `integrations/${integrationPost.id}`,
    });

    sessionRoute.overrideLogicalId("scooby_session");

    const apiStage = new Apigatewayv2Stage(this, "stage", {
      apiId: api.id,
      name: config.stageName,
      autoDeploy: true,
      routeSettings: [{
        routeKey: sessionRoute.routeKey,
        throttlingBurstLimit: 10,
        throttlingRateLimit: 2,
      }],
    });

    // custom domain
    const cert = new AcmCertificate(this, "cert", {
      domainName: "weights-api.doingcloudstuff.com",
      validationMethod: "DNS",
    });

    new AcmCertificateValidation(this, "cert-validation", {
      certificateArn: cert.arn,
    });

    const apiDomain = new Apigatewayv2DomainName(this, "apiCustomDomain", {
      domainName: "weights-api.doingcloudstuff.com",
      domainNameConfiguration: {
        certificateArn: cert.arn,
        endpointType: "REGIONAL",
        securityPolicy: "TLS_1_2",
      },
    });

    new Apigatewayv2ApiMapping(this, "apiMapping", {
      apiId: api.id,
      stage: apiStage.name,
      domainName: apiDomain.domainName,
    });

    new Route53Record(this, "apiRecord", {
      name: "weights-api.doingcloudstuff.com",
      type: "A",
      zoneId: zone.id,
      alias: {
        name: apiDomain.domainNameConfiguration.targetDomainName,
        zoneId: apiDomain.domainNameConfiguration.hostedZoneId,
        evaluateTargetHealth: false,
      },
    });

    // Output
    new TerraformOutput(this, "url", {
      value: api.apiEndpoint,
    });

    new TerraformOutput(this, "apiDomainOutput", {
      value: apiDomain,
    });
  }
}

export function createStack(app: App) {
  return new MyStack(app, "scooby", {
    runtime: "python3.13",
    stageName: "prod",
    version: "v0.2.0",
  });
}

if (require.main === module) {
  const app = new App();
  const stack = createStack(app);
  new CloudBackend(stack, {
    hostname: "app.terraform.io",
    organization: "doingcloudstuff",
    workspaces: new NamedCloudWorkspace("scooby"),
  });

  app.synth();
}
