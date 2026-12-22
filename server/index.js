import { buildServer } from './app.js';

const PORT = process.env.PORT || 3000;

let server;
try {
  server = buildServer();
} catch (err) {
  console.error(`Fatal configuration error: ${err.message}`);
  process.exit(1);
}

const { httpServer } = server;

function startServer(port) {
  httpServer
    .listen(port, () => {
      console.log(`QRShare server running on port ${port}`);
    })
    .on('error', (err) => {
      if (err.code === 'EADDRINUSE' && process.env.NODE_ENV !== 'production') {
        console.warn(`Port ${port} in use, trying port ${Number(port) + 1}...`);
        startServer(Number(port) + 1);
      } else {
        console.error('Server error:', err);
        process.exit(1);
      }
    });
}

startServer(PORT);
