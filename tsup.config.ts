import { defineConfig } from 'tsup';

export default defineConfig({
	entry: ['src/index.ts'],
	format: 'cjs',
	target: 'node24',
	minify: true,
	clean: true,
	// node:sqlite only exists under its prefixed name: tsup's default strips
	// "node:" and the bundle would require("sqlite"), which doesn't exist.
	removeNodeProtocol: false,
});
