import { Reminders } from "./infra/reminders.ts";
import { App } from "aws-cdk-lib";
import { ScoobyStack } from "./infra/stack.ts";

const app = new App();
new ScoobyStack(app, "ScoobyApi");
new Reminders(app, "ScoobyReminders");
app.synth();
