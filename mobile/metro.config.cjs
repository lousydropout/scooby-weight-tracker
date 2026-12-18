const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");
const config = getDefaultConfig(__dirname);
// Metro also needs the shared appearance, measurement and calendar helpers.
config.watchFolders.push(path.resolve(__dirname, "../web/src"));
module.exports = config;
