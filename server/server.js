require('dotenv').config();
const { createApp } = require('./lib/app');

const mode = process.env.DEPLOY_MODE || 'local';
if (!['local', 'cloud'].includes(mode)) throw new Error('DEPLOY_MODE harus local atau cloud.');

const localRoutes = mode === 'local' ? require('./lib/local-routes') : null;
const app = createApp({ mode, localRoutes });
const port = process.env.PORT || 3000;

if (require.main === module) {
  const onStart = () => {
    console.log(`\nCV Builder : http://localhost:${port}/cv${mode === 'local' ? `\nEasy Apply : http://localhost:${port}/apply` : ''}\n`);
  };
  if (mode === 'local') app.listen(port, '127.0.0.1', onStart);
  else app.listen(port, onStart);
}

module.exports = app;
