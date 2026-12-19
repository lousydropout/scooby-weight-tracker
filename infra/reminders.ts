import { Stack, CfnOutput, DockerImage, AssetHashType } from "aws-cdk-lib";
import { CfnRole } from "aws-cdk-lib/aws-iam";
import { CfnFunction } from "aws-cdk-lib/aws-lambda";
import { CfnSchedule } from "aws-cdk-lib/aws-scheduler";
import { Asset } from "aws-cdk-lib/aws-s3-assets";
import type { Construct } from "constructs";
import { join } from "node:path";
import { buildSync } from "esbuild";

export class Reminders extends Stack {
  constructor(scope: Construct, id: string) {
    super(scope, id, {
      env: { region: "us-west-2" },
      terminationProtection: true,
    });
    const folder = join(import.meta.dirname, "..", "reminders");
    const code = new Asset(this, "Delivery", {
      path: folder,
      assetHashType: AssetHashType.OUTPUT,
      bundling: {
        image: DockerImage.fromRegistry("scratch"),
        local: {
          tryBundle(outdir) {
            buildSync({
              entryPoints: [join(folder, "index.mjs")],
              platform: "node",
              target: "node24",
              bundle: true,
              format: "cjs",
              outfile: join(outdir, "index.js"),
              external: ["@aws-sdk/*"],
            });
            return true;
          },
        },
      },
    });
    const role = (name: string, service: string, Statement: object[]) =>
      new CfnRole(this, name, {
        assumeRolePolicyDocument: {
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Principal: { Service: service + ".amazonaws.com" },
              Action: "sts:AssumeRole",
              ...(service === "scheduler"
                ? {
                    Condition: {
                      StringEquals: { "aws:SourceAccount": this.account },
                      ArnLike: {
                        "aws:SourceArn": this.formatArn({
                          service: "scheduler",
                          resource: "schedule-group",
                          resourceName: "default",
                        }),
                      },
                    },
                  }
                : {}),
            },
          ],
        },
        policies: [
          {
            policyName: "ScoobyReminders",
            policyDocument: { Version: "2012-10-17", Statement },
          },
        ],
      });
    const table = this.formatArn({
      service: "dynamodb",
      resource: "table",
      resourceName: "ScoobyTable",
    });
    const execution = role("DeliveryRole", "lambda", [
      {
        Effect: "Allow",
        Action: "dynamodb:Query",
        Resource: table,
        Condition: {
          "ForAllValues:StringLike": {
            "dynamodb:LeadingKeys": ["care#*", "registry#pets", "push#devices"],
          },
        },
      },
      {
        Effect: "Allow",
        Action: ["dynamodb:DeleteItem", "dynamodb:UpdateItem"],
        Resource: table,
        Condition: {
          "ForAllValues:StringEquals": {
            "dynamodb:LeadingKeys": ["push#devices"],
          },
        },
      },
      {
        Effect: "Allow",
        Action: "ssm:GetParameter",
        Resource: this.formatArn({
          service: "ssm",
          resource: "parameter",
          resourceName: "scooby/reminders/vapid",
        }),
      },
      {
        Effect: "Allow",
        Action: [
          "logs:CreateLogGroup",
          "logs:CreateLogStream",
          "logs:PutLogEvents",
        ],
        Resource:
          "arn:" +
          this.partition +
          ":logs:" +
          this.region +
          ":" +
          this.account +
          ":log-group:/aws/lambda/ScoobyReminders-*",
      },
    ]);
    const task = new CfnFunction(this, "Check", {
      runtime: "nodejs24.x",
      role: execution.attrArn,
      timeout: 120,
      memorySize: 256,
      handler: "index.handler",
      code: { s3Bucket: code.s3BucketName, s3Key: code.s3ObjectKey },
    });
    new CfnOutput(this, "WalkDelivery", {
      value: task.ref,
      exportName: "ScoobyReminders-Delivery",
    });
    const schedule = role("ScheduleRole", "scheduler", [
      {
        Effect: "Allow",
        Action: "lambda:InvokeFunction",
        Resource: task.attrArn,
      },
    ]);
    new CfnSchedule(this, "Morning", {
      scheduleExpression: "cron(0 9 * * ? *)",
      scheduleExpressionTimezone: "America/Los_Angeles",
      flexibleTimeWindow: { mode: "OFF" },
      target: {
        arn: task.attrArn,
        roleArn: schedule.attrArn,
        input: JSON.stringify({ action: "daily" }),
        retryPolicy: {
          maximumRetryAttempts: 2,
          maximumEventAgeInSeconds: 1800,
        },
      },
    });
  }
}
