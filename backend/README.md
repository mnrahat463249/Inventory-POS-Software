# Future Backend Architecture — Demo Pharmacy Management

This directory reserves the modular structure for the planned **Node.js + Express.js + MongoDB (Mongoose)** backend to be implemented in Phase 2.

## Planned Structure

```text
backend/
  src/
    config/         # Environment variables, MongoDB connection, Multer storage config
    controllers/    # Request/response handlers per domain module
    models/         # Mongoose schemas (Product, Batch, Sale, Purchase, Customer, Supplier, etc.)
    routes/         # Express REST API routers (/api/v1/...)
    middleware/     # JWT auth, RBAC permissions, Zod validation, Multer upload, error handler
    services/       # Business logic (FEFO batch allocation, atomic stock transactions, reporting)
    validators/     # Shared Zod schemas matching frontend src/schemas/
    utils/          # Currency helpers, invoice numbering, audit logging
```

## API Integration Ready

The frontend currently persists data via Dexie.js (IndexedDB) behind repository interfaces in `src/repositories/` and service facades in `src/services/`. To switch to the Express REST API in Phase 2, swap the repository provider in `src/repositories/index.ts` to HTTP implementations using `src/services/apiClient.ts` without modifying UI components.
