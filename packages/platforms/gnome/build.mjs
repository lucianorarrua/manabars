/**
 * Build the installable GNOME extension into `dist-ext/` (one-shot).
 * See esbuild.config.mjs for the shared options; dev.mjs for the watch loop.
 */

import { build } from "esbuild";
import { OUT, buildOptions, copyAssets, prepareOut } from "./esbuild.config.mjs";

prepareOut();
await build(buildOptions);
copyAssets();

console.log(`\nBuilt extension → ${OUT}`);
