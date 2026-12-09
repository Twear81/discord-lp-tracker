import path from "path";

// tsup bundles everything into dist/index.js and tsx runs src/*.ts directly:
// in both cases this module's directory sits one level below the repo root.
// (It lived in index.ts before, which tactician.ts had to import — a cycle.)
export const TACTICIAN_FILE_PATH = path.resolve(__dirname, "../tft-tactician.json");

// Fonts of the images drawn locally (yearly banner, LP chart); same depth rule.
export const FONTS_DIR = path.resolve(__dirname, "../assets/fonts");
