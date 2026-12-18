const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");
const config = getDefaultConfig(__dirname);
// Only the PWA's dependency-free weight, gallery and calendar helpers are imported.
config.watchFolders.push(path.resolve(__dirname, "../web/src"));
module.exports = config;
