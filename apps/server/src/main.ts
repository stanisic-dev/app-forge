import { loadConfig, validateConfig } from './config.js';
import { createProxy } from './server.js';

const config = loadConfig(process.env);
const problems = validateConfig(config);
if (problems.length) {
  console.error(`app-forge server will not start:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
createProxy(config).listen(config.port, config.host, () => {
  console.log(
    `app-forge proxy on http://${config.host}:${config.port} → ${config.provider} (${config.allowedModels.join(', ')})`,
  );
});
