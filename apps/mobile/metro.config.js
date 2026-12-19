// Monorepo-aware Metro config. Workspace packages (@sceneseen/*) are TypeScript source.
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");
const config = getDefaultConfig(projectRoot);

config.watchFolders = [...new Set([...(config.watchFolders ?? []), workspaceRoot])];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, "node_modules"), path.resolve(workspaceRoot, "node_modules")];
// One copy of React in the bundle, even though apps/web pins another version in its own node_modules.
const single = (name) => path.dirname(require.resolve(`${name}/package.json`, { paths: [projectRoot] }));
config.resolver.extraNodeModules = { ...config.resolver.extraNodeModules, react: single("react"), "react-dom": single("react-dom"), "react-native": single("react-native") };

module.exports = config;
