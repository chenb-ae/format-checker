// inject BACKEND_API_URL into frontend/config.js during Vercel build
const fs = require('fs');
const path = require('path');

const configPath = path.join(__dirname, 'frontend', 'config.js');
const backendUrl = process.env.BACKEND_API_URL || '';

const content = `// auto-generated during Vercel build
window.APP_CONFIG = {
    BACKEND_API_URL: "${backendUrl.trim()}"
};
`;

try {
    fs.writeFileSync(configPath, content, 'utf8');
    console.log('[build-config] Successfully generated frontend/config.js');
    console.log('[build-config] BACKEND_API_URL set to:', backendUrl ? backendUrl : '(empty - local fallback)');
} catch (err) {
    console.error('[build-config] Failed to write config.js:', err);
    process.exit(1);
}
