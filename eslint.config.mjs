import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = [{ignores:[".agents/**",".codex/**",".taste-skill/**"]}, ...nextVitals, ...nextTs];

export default eslintConfig;
