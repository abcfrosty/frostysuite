const fs = require('fs');
const path = require('path');
const ts = require('typescript');

// Loads the app's TypeScript the way tests/sources.spec.js does: compiled with the app's own settings.
const { config } = ts.readConfigFile(path.resolve(__dirname, '../tsconfig.json'), ts.sys.readFile);
const { options } = ts.parseJsonConfigFileContent({ ...config, files: [], include: [] }, ts.sys, path.resolve(__dirname, '..'));

module.exports = () => {
    const modules = new Map();
    const load = (file) => {
        if (!modules.has(file)) {
            const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
                fileName: file,
                compilerOptions: { ...options, module: ts.ModuleKind.CommonJS },
            });
            const exports = {};
            modules.set(file, exports);
            new Function('require', 'exports', outputText)((name) => (
                name.startsWith('.') ? load(`${path.resolve(path.dirname(file), name)}.ts`) : require(name)
            ), exports);
        }
        return modules.get(file);
    };
    return (name) => load(path.resolve(__dirname, '../src/glass', `${name}.ts`));
};
