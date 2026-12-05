// Keeps the chief app running on the Mac (port 3001; the case conference app uses 3000).
module.exports = {
  apps: [
    {
      name: 'chief-app',
      script: 'node_modules/.bin/next',
      args: 'start --hostname 127.0.0.1 -p 3001',
      cwd: __dirname,
      autorestart: true,
      restart_delay: 3000,
      max_restarts: 10,
      out_file: 'logs/out.log',
      error_file: 'logs/error.log',
      merge_logs: true,
      env: { NODE_ENV: 'production', PORT: 3001 },
    },
  ],
};
