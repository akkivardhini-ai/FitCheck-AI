/**
 * Deprecated duplicate server file kept to avoid deleting existing paths.
 * The active FitCheck AI Express backend is located at: src/server/app.js
 * Paid AnyWear API calls have been removed.
 */

const app = require("./server/app");

const PORT = Number(process.env.PORT) || 5000;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`FitCheck AI backend running on http://localhost:${PORT}`);
  });
}

module.exports = app;
