import { it, expect } from "vitest";
import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { Reminders } from "../infra/reminders.ts";
it("limits daily reminder delivery to an isolated role and a Pacific schedule", () => {
  const template = Template.fromStack(
    new Reminders(new App({ analyticsReporting: false }), "ScoobyReminders"),
  );
  template.resourceCountIs("AWS::Lambda::Function", 1);
  template.resourceCountIs("AWS::IAM::Role", 2);
  template.hasResourceProperties("AWS::Scheduler::Schedule", {
    ScheduleExpression: "cron(0 9 * * ? *)",
    ScheduleExpressionTimezone: "America/Los_Angeles",
    FlexibleTimeWindow: { Mode: "OFF" },
    Target: { Input: '{"action":"daily"}' },
  });
  const policies =
    template.toJSON().Resources.DeliveryRole.Properties.Policies[0]
      .PolicyDocument.Statement;
  expect(
    policies[0].Condition["ForAllValues:StringLike"]["dynamodb:LeadingKeys"],
  ).toEqual(["care#*", "registry#pets", "push#devices"]);
  expect(
    policies[1].Condition["ForAllValues:StringEquals"]["dynamodb:LeadingKeys"],
  ).toEqual(["push#devices"]);
  expect(JSON.stringify(policies)).not.toMatch(/Scan|PutItem|s3:|ssm:Put/);
});
