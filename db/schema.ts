import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const desks = sqliteTable("desks", {
  owner: text("owner").primaryKey(),
  version: integer("version").notNull(),
  nextBrief: text("next_brief").notNull(),
}, t => [index("desks_due").on(t.nextBrief)]);

export const revisions = sqliteTable("revisions", {
  owner: text("owner").notNull(),
  version: integer("version").notNull(),
}, t => [primaryKey({columns:[t.owner,t.version]})]);

export const records = sqliteTable("records", {
  owner: text("owner").notNull(),
  kind: text("kind").notNull(),
  id: text("id").notNull(),
  payload: text("payload").notNull(),
}, t => [primaryKey({columns:[t.owner,t.kind,t.id]})]);

export const quotas = sqliteTable("quotas", {
  owner: text("owner").primaryKey(),
  date: text("date").notNull(),
  count: integer("count").notNull(),
});

export const aiBriefings = sqliteTable("ai_briefings", {
  owner: text("owner").notNull(),
  date: text("date").notNull(),
  attempt: text("attempt").notNull(),
  status: text("status").notNull(),
  startedAt: integer("started_at").notNull(),
  result: text("result"),
}, t => [primaryKey({columns:[t.owner,t.date]})]);

export const customerTransition = sqliteTable("customer_transition", {
  owner: text("owner").notNull(),
  customerId: text("customer_id").notNull(),
  status: text("status").notNull(),
}, t => [primaryKey({columns:[t.owner,t.customerId]})]);

export const customerTransitionNotice = sqliteTable("customer_transition_notice", {
  owner: text("owner").primaryKey(),
  dismissed: integer("dismissed").notNull().default(0),
});

export const radarActivation = sqliteTable("radar_activation", {
  owner: text("owner").primaryKey(), enabledAt: text("enabled_at").notNull(),
});
export const radarMemory = sqliteTable("radar_memory", {
  owner: text("owner").notNull(), customer: text("customer").notNull(),
  fingerprint: text("fingerprint").notNull(), day: text("day").notNull(),
  cursor: integer("cursor").notNull(), payload: text("payload").notNull(),
}, t => [primaryKey({columns:[t.owner,t.customer]})]);
export const radarUsage = sqliteTable("radar_usage", {
  owner: text("owner").notNull(), id: text("id").notNull(), started: text("started").notNull(),
  finished: text("finished"), status: integer("status"), inputTokens: integer("input_tokens"), outputTokens: integer("output_tokens"),
}, t => [primaryKey({columns:[t.owner,t.id]})]);
export const radarLock = sqliteTable("radar_lock", {
  owner: text("owner").primaryKey(), token: text("token").notNull(), expires: integer("expires").notNull(),
});

export const consoleAccounts = sqliteTable("console_accounts", {
  owner: text("owner").primaryKey(),
  email: text("email"), name: text("name"), character: text("character"),
  firstSeen: text("first_seen"), lastSeen: text("last_seen"),
}, t => [index("console_accounts_email").on(t.email)]);

export const consoleAccess = sqliteTable("console_access", {
  digest: text("digest").primaryKey(), owner: text("owner").notNull(),
  challenge: text("challenge"), expires: integer("expires").notNull(),
}, t => [index("console_access_expires").on(t.expires)]);

export const consoleGrants = sqliteTable("console_grants", {
  seq: integer("seq").primaryKey({autoIncrement:true}), owner: text("owner").notNull(),
  admin: text("admin").notNull(), action: text("action").notNull(),
  beforePlan: text("before_plan").notNull(), afterPlan: text("after_plan").notNull(),
  expires: text("expires"), reason: text("reason").notNull(), at: text("at").notNull(),
}, t => [index("console_grants_owner").on(t.owner,t.seq)]);

export const officialNotices = sqliteTable("official_notices", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  detail: text("detail"),
  link: text("link"),
  audience: text("audience").notNull(),
  selected: text("selected").notNull(),
  author: text("author").notNull(),
  createdAt: text("created_at").notNull(),
  scheduledAt: text("scheduled_at").notNull(),
  sentAt: text("sent_at"),
  status: text("status").notNull(),
  targetCount: integer("target_count").notNull(),
  revision: integer("revision").notNull(),
  writeId: text("write_id").notNull(),
  failures: integer("failures").notNull().default(0),
}, t => [
  index("official_notices_due").on(t.status, t.scheduledAt),
  index("official_notices_created").on(t.createdAt, t.id),
]);

export const officialNoticeRecipients = sqliteTable("official_notice_recipients", {
  notice: text("notice").notNull().references(() => officialNotices.id),
  owner: text("owner").notNull(),
  readAt: text("read_at"),
}, t => [
  primaryKey({columns: [t.notice, t.owner]}),
  index("official_notice_inbox").on(t.owner, t.notice),
]);

export const officialNoticeAudit = sqliteTable("official_notice_audit", {
  request: text("request").primaryKey(),
  notice: text("notice").notNull().references(() => officialNotices.id),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  at: text("at").notNull(),
  targetCount: integer("target_count").notNull(),
}, t => [index("official_notice_audit_notice").on(t.notice, t.at)]);
