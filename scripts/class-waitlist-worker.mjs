import pg from "pg";

function configuredDatabase() {
  const url = new URL(process.env.STUDIO_CLASS_WAITLIST_DATABASE_URL ?? "");
  const loopback = ["127.0.0.1","localhost","[::1]"].includes(url.hostname);
  if (url.protocol !== "postgresql:" || !url.username || url.hash
    || [...url.searchParams.keys()].some(name => name !== "sslmode")
    || (!loopback && (!url.password || url.searchParams.get("sslmode") !== "verify-full"))
    || (loopback && process.env.NODE_ENV === "production")) {
    throw new Error("The waitlist worker needs its restricted PostgreSQL login and verified TLS.");
  }
  url.searchParams.delete("sslmode");
  return { url, loopback };
}

async function run() {
  const { url, loopback } = configuredDatabase();
  const pool = new pg.Pool({ connectionString: url.href, max: 1, connectionTimeoutMillis: 2500,
    statement_timeout: 12000, ssl: loopback ? false : { rejectUnauthorized: true } });
  try {
    const { rows } = await pool.query("select studio_private.waitlist_tick($1) as offered", [20]);
    console.log(JSON.stringify({ offered: rows[0]?.offered ?? 0 }));
  } finally {
    await pool.end();
  }
}

try {
  await run();
} catch {
  console.error("The waitlist worker could not finish its authorized batch.");
  process.exitCode = 1;
}
