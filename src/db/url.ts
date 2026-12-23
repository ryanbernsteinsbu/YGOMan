/** The database from `npm run db`, unless DATABASE_URL names another one. */
export const databaseUrl = process.env.DATABASE_URL ?? "postgres://dev:dev@localhost:5433/cards";
