import { App } from "aws-cdk-lib";
import { ScoobyStack } from "./infra/stack.ts";

const app = new App();
new ScoobyStack(app, "ScoobyApi");
app.synth();
