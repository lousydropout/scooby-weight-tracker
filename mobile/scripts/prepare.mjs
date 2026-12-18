import { writeFileSync, readFileSync } from "node:fs";
const file = ".env.production.local";
const name = "EXPO_PUBLIC_COGNITO_CLIENT_ID";
if (process.argv.includes("--check")) {
  const value = readFileSync(file, "utf8");
  if (!/^EXPO_PUBLIC_COGNITO_CLIENT_ID=[a-zA-Z0-9]{15,64}\n$/.test(value))
    throw new Error(
      "Regenerate the public client configuration with bun run prepare:ios.",
    );
} else {
  const id = process.env[name];
  if (!id || !/^[a-zA-Z0-9]{15,64}$/.test(id))
    throw new Error(
      "Set EXPO_PUBLIC_COGNITO_CLIENT_ID in mobile/.env.local first.",
    );
  writeFileSync(file, name + "=" + id + "\n", { mode: 0o600 });
}
