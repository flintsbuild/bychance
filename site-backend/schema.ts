import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const rooms = sqliteTable("chance_rooms", {
  code: text("code").primaryKey(),
  pairHash: text("pair_hash"),
  version: integer("version").notNull().default(1),
  data: text("data").notNull(),
}, table => [uniqueIndex("chance_rooms_pair_hash").on(table.pairHash)]);

export const pairBackends = sqliteTable("chance_pair_backends", {
  pairHash: text("pair_hash").primaryKey(),
  backend: text("backend", {enum: ["supabase", "demo"]}).notNull()
});

export const seekers = sqliteTable("chance_seekers", {
  ticket: text("ticket").primaryKey(),
  type: text("type").notNull(),
  ownCode: text("own_code").notNull(),
  code: text("code").notNull(),
  waiting: integer("waiting").notNull().default(1),
  queuedAt: integer("queued_at").notNull()
}, table => [index("chance_waiting").on(table.waiting, table.queuedAt), index("chance_assigned").on(table.code)]);

export const introductions = sqliteTable("chance_introductions", {
  ticket: text("ticket").notNull(),
  seen: text("seen").notNull()
}, table => [primaryKey({columns: [table.ticket, table.seen]})]);
