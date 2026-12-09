async function storage(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS dayline_service_flags (service TEXT PRIMARY KEY, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)))").run();
}

export async function studyEnabled(db) {
  try {
    const row = await db.prepare("SELECT enabled FROM dayline_service_flags WHERE service='study'").first();
    return row?.enabled === 1;
  } catch {
    return false;
  }
}

export async function setStudyEnabled(db, enabled) {
  await storage(db);
  await db.prepare("INSERT INTO dayline_service_flags(service,enabled) VALUES('study',?) ON CONFLICT(service) DO UPDATE SET enabled=excluded.enabled").bind(Number(enabled)).run();
}
