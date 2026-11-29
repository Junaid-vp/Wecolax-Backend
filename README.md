# Wecolax-Backend

Standalone Node.js + Express 5 + TypeScript MVC backend for **WeColax**.

## Architecture

- `src/Business/` — Business registration Controller, Routes, Services, Validator
- `src/Creator/` — Creator registration Controller, Routes, Services, Validator
- `src/Shared/` — Global utilities & infrastructure shared across domains (`Config`, `Lib`, `Middleware`, `Services`, `Controllers`, `Routes`, `Validators`, `Utils`)

## Local Development

```bash
cp .env.example .env   # Configure local PostgreSQL & Redis
npm install
npx prisma db push
npm run dev
```
