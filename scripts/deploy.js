const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const config = require(path.join(root, 'deployment.config.json'));

const deployCommands = {
    vercel: ['--yes', 'vercel@latest', '--prod'],
    cloudflare: ['--yes', 'wrangler@4', 'deploy']
};

const command = deployCommands[config.target];
if (!command) {
    throw new Error('deployment.config.json target must be "vercel" or "cloudflare".');
}

console.log(`Deploying Dictionary Manager to ${config.target}...`);
const result = spawnSync('npx', command, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32'
});

if (result.error) throw result.error;
if (result.status !== 0) {
    process.exitCode = result.status || 1;
}
