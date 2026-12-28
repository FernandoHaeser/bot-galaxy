import esbuild from "esbuild";
import { builtinModules } from "node:module";

const stubNodeBuiltins = {
  name: "stub-node-builtins",
  setup(build) {
    const filter = new RegExp(`^(node:)?(${builtinModules.join("|")})$`);
    build.onResolve({ filter }, (args) => ({ path: args.path, namespace: "node-stub" }));
    build.onLoad({ filter: /.*/, namespace: "node-stub" }, () => ({ contents: "module.exports = {};", loader: "js" }));
  },
};

await esbuild.build({
  entryPoints: ["harness/main.ts"],
  bundle: true,
  format: "iife",
  target: "es2020",
  loader: { ".glb": "binary", ".woff2": "dataurl" },
  plugins: [stubNodeBuiltins],
  outfile: "harness/harness.bundle.js",
  logLevel: "info",
});
