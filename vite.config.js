// In development the API runs separately: docker compose up, then npm run dev.
export default { server: { proxy: { "/api": "http://127.0.0.1:3427" } } };
