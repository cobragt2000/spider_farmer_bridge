import { readFileSync } from "node:fs";
import resolve from "@rollup/plugin-node-resolve";
import typescript from "@rollup/plugin-typescript";
import replace from "@rollup/plugin-replace";
import terser from "@rollup/plugin-terser";

const pkg = JSON.parse(readFileSync("./package.json", "utf8"));

// A parallel-test variant (scripts/build_variant.py): SF_VARIANT = {"DOMAIN": "sf_neu", ...}
// rewrites the literals of src/core/variant.ts by constant name, SF_CARD_OUT is the output file.
// Without SF_VARIANT this is the default build, byte for byte.
const variant = process.env.SF_VARIANT ? JSON.parse(process.env.SF_VARIANT) : null;

function variantConstants(values) {
  return {
    name: "sf-variant-constants",
    transform(code, id) {
      if (!values || !id.replace(/\\/g, "/").endsWith("/src/core/variant.ts")) return null;
      let out = code;
      for (const [name, value] of Object.entries(values)) {
        const re = new RegExp(`^(export const ${name} = )"[^"\\n]*";$`, "m");
        if (!re.test(out)) this.error(`src/core/variant.ts has no string constant ${name}`);
        out = out.replace(re, (_m, head) => `${head}${JSON.stringify(String(value))};`);
      }
      return { code: out, map: null };
    },
  };
}

// One ES module, as in the baseline: the integration serves exactly one file
// (/sf_bridge_frontend/spider-farmer-card.js) and three.min.js beside it.
export default {
  input: "src/index.ts",
  output: {
    file: process.env.SF_CARD_OUT || "dist/spider-farmer-card.js",
    format: "es",
    inlineDynamicImports: true,
    banner: `/*! spider-farmer-card v${pkg.version} | MIT */`,
  },
  plugins: [
    variantConstants(variant),
    replace({ preventAssignment: true, values: { __CARD_VERSION__: pkg.version } }),
    resolve(),
    typescript({ tsconfig: "./tsconfig.build.json" }),
    terser({ format: { comments: /^!/ } }),
  ],
};
