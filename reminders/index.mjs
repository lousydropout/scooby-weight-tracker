import {
  DynamoDBClient,
  QueryCommand,
  DeleteItemCommand,
  UpdateItemCommand,
} from "@aws-sdk/client-dynamodb";
import { SSMClient, GetParameterCommand } from "@aws-sdk/client-ssm";
import { sendNotification } from "web-push";
import { check } from "./check.mjs";

const db = new DynamoDBClient({});
const TableName = "ScoobyTable";
const key = (d) => ({ TableName, Key: { name: d.name, datetime: d.datetime } });
async function signingKey() {
  const result = await new SSMClient({}).send(
    new GetParameterCommand({
      Name: "/scooby/reminders/vapid",
      WithDecryption: true,
    }),
  );
  const { publicKey, privateKey } = JSON.parse(result.Parameter.Value);
  if (!publicKey || !privateKey) throw Error("Signing key unavailable");
  return {
    subject: "https://scooby.doingcloudstuff.com",
    publicKey,
    privateKey,
  };
}
const io = {
  async list(partition) {
    let ExclusiveStartKey;
    const rows = [];
    const health = partition.startsWith("care#");
    do {
      const page = await db.send(
        new QueryCommand({
          TableName,
          KeyConditionExpression: "#pk=:pk",
          ExpressionAttributeNames: {
            "#pk": "name",
            ...(health ? { "#d": "deleted", "#when": "due" } : {}),
          },
          ExpressionAttributeValues: { ":pk": { S: partition } },
          ProjectionExpression: health ? "#d,#when" : undefined,
          ExclusiveStartKey,
          ConsistentRead: true,
        }),
      );
      rows.push(...page.Items);
      ExclusiveStartKey = page.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return rows;
  },
  async claim(d, today) {
    try {
      await db.send(
        new UpdateItemCommand({
          ...key(d),
          ConditionExpression:
            "attribute_exists(#pk) AND (attribute_not_exists(lastDay) OR lastDay <> :day)",
          ExpressionAttributeNames: { "#pk": "name" },
          UpdateExpression: "SET lastDay=:day",
          ExpressionAttributeValues: { ":day": { S: today } },
        }),
      );
      return true;
    } catch (e) {
      if (e.name === "ConditionalCheckFailedException") return false;
      throw e;
    }
  },
  async remove(d, today) {
    await db.send(
      new DeleteItemCommand({
        ...key(d),
        ConditionExpression: "lastDay=:day",
        ExpressionAttributeValues: { ":day": { S: today } },
      }),
    );
  },
  async release(d, today) {
    await db.send(
      new UpdateItemCommand({
        ...key(d),
        ConditionExpression: "lastDay=:day",
        ExpressionAttributeValues: { ":day": { S: today } },
        UpdateExpression: "REMOVE lastDay",
      }),
    );
  },
  async send(device, pet) {
    await sendNotification(device, pet, {
      TTL: 21600,
      timeout: 6000,
      vapidDetails: await signingKey(),
    });
  },
};
export async function handler(event) {
  const dry = event?.action === "verify";
  if (!dry && event?.action !== "daily") return { sent: 0 };
  if (dry) await signingKey();
  return check(io, new Date(), dry);
}
