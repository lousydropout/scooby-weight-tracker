import { App, Testing } from "cdktf";
import { context } from "../cdktf.json";
import { createStack } from "../main";

// Exercise the real stack locally, without attaching the remote backend.
const config = JSON.parse(Testing.synth(createStack(new App({ context }))));
const resources = config.resource;
const routes = resources.aws_apigatewayv2_route;

describe("Scooby API boundary", () => {
  it("exposes only one public session route", () => {
    expect(Object.keys(routes).sort()).toEqual([
      "routeGet",
      "routePost",
      "scooby_session",
    ]);
    expect(routes.scooby_session).toMatchObject({
      route_key: "POST /auth/session",
      authorization_type: "NONE",
      target: "integrations/${aws_apigatewayv2_integration.integrationPost.id}",
    });
  });

  it.each(["Get", "Post"])(
    "requires the pool access token for %s",
    (method) => {
      expect(routes["route" + method]).toMatchObject({
        route_key: method.toUpperCase() + " /{name}",
        authorizer_id: "${aws_apigatewayv2_authorizer.scooby_cognito.id}",
        authorization_type: "JWT",
        authorization_scopes: ["aws.cognito.signin.user.admin"],
        target:
          "integrations/${aws_apigatewayv2_integration.integration" +
          method +
          ".id}",
      });
      expect(
        resources.aws_apigatewayv2_integration["integration" + method],
      ).toMatchObject({
        integration_type: "AWS_PROXY",
        integration_uri:
          "${aws_lambda_function.weight" + method + ".invoke_arn}",
      });
    },
  );

  it("binds JWTs to the configured issuer and audience", () => {
    expect(resources.aws_apigatewayv2_authorizer.scooby_cognito).toMatchObject({
      identity_sources: ["$request.header.Authorization"],
      authorizer_type: "JWT",
      jwt_configuration: {
        audience: ["${var.scooby_client}"],
        issuer:
          "https://cognito-idp.us-west-2.amazonaws.com/${var.scooby_pool}",
      },
    });
  });

  it("limits credentialed CORS to both Scooby HTTPS origins", () => {
    const cors = resources.aws_apigatewayv2_api["api-gw"].cors_configuration;
    expect(cors.allow_credentials).toBe(true);
    expect(cors.allow_origins.sort()).toEqual([
      "https://scooby.doingcloudstuff.com",
      "https://www.scooby.doingcloudstuff.com",
    ]);
    expect(cors.allow_headers.sort()).toEqual([
      "authorization",
      "content-type",
      "x-scooby",
    ]);
    expect(cors.allow_methods.sort()).toEqual(["GET", "OPTIONS", "POST"]);
  });

  it("throttles public sign-in attempts", () => {
    expect(resources.aws_apigatewayv2_stage.stage).toMatchObject({
      name: "prod",
      route_settings: [
        {
          route_key: "${aws_apigatewayv2_route.scooby_session.route_key}",
          throttling_burst_limit: 10,
          throttling_rate_limit: 2,
        },
      ],
    });
  });
});
describe("Scooby deployment", () => {
  it.each(["Get", "Post"])(
    "packages the correct %s handler with profile configuration",
    (method) => {
      expect(resources.aws_lambda_function["weight" + method]).toMatchObject({
        handler: method.toLowerCase() + ".handler",
        runtime: "python3.13",
        timeout: 12,
        s3_key: "${aws_s3_object.lambda-archive.key}",
        source_code_hash: expect.any(String),
        environment: {
          variables: {
            SCOOBY_CLIENT: "${var.scooby_client}",
            SCOOBY_POOL: "${var.scooby_pool}",
            SCOOBY_PROFILES: "${var.scooby_profiles}",
            SCOOBY_SUBS: "${var.scooby_subs}",
          },
        },
      });
    },
  );
  it("keeps membership variables sensitive with no defaults", () => {
    for (const key of ["scooby_profiles", "scooby_subs"]) {
      expect(config.variable[key].sensitive).toBe(true);
      expect(config.variable[key]).not.toHaveProperty("default");
    }
  });
  it("retains the history key schema and on-demand table", () => {
    expect(resources.aws_dynamodb_table["scooby-table"]).toMatchObject({
      name: "ScoobyTable",
      hash_key: "name",
      range_key: "datetime",
      billing_mode: "PAY_PER_REQUEST",
    });
  });
  it("uses the DNS-validated certificate for the regional API hostname", () => {
    const name = "weights-api.doingcloudstuff.com";
    expect(resources.aws_acm_certificate.cert).toMatchObject({
      domain_name: name,
      validation_method: "DNS",
    });
    expect(
      resources.aws_acm_certificate_validation["cert-validation"]
        .certificate_arn,
    ).toBe("${aws_acm_certificate.cert.arn}");
    expect(
      resources.aws_apigatewayv2_domain_name.apiCustomDomain,
    ).toMatchObject({
      domain_name: name,
      domain_name_configuration: {
        endpoint_type: "REGIONAL",
        security_policy: "TLS_1_2",
        certificate_arn: "${aws_acm_certificate.cert.arn}",
      },
    });
    expect(resources.aws_route53_record.apiRecord).toMatchObject({
      type: "A",
      name,
    });
  });
});
