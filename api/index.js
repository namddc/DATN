// Vercel Serverless Entrypoint for HanyuAI Express Backend
// Re-exports compiled Express app from server/dist/app.js
const { app } = require('../server/dist/app');

module.exports = app;
