/**
 * Vercel build script:
 * Injects BACKEND_API_URL from environment variables into frontend/config.js.
 * This runs automatically during Vercel deployment build step.
 */
const fs = require('fs');
const path = require('path');

const configPath = path.join(__dirname, 'frontend', 'config.js');
const backendUrl = process.env.BACKEND_API_URL || '';

const content = `// Auto-generated during Vercel build phase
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
