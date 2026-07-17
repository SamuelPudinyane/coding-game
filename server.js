require("dotenv").config();
const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { Pool } = require("pg");
const port = Number(process.env.PORT) || 4173,
  root = __dirname;
const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT) || 5432,
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
});
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};
async function initialize() {
  const schema = fs.readFileSync(
    path.join(root, "database", "schema.sql"),
    "utf8",
  );
  await pool.query(schema);
}
function json(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}
async function body(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100000) throw Error("Request too large");
  }
  return JSON.parse(raw || "{}");
}
function validId(value) {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}
const appUrl = (process.env.APP_URL || `http://localhost:${port}`).replace(
  /\/$/,
  "",
);
const authRequired = process.env.AUTH_REQUIRED === "true";
const oauth = {
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID,
    secret: process.env.GOOGLE_CLIENT_SECRET,
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    profile: "https://openidconnect.googleapis.com/v1/userinfo",
    scope: "openid email profile",
  },
  microsoft: {
    clientId: process.env.MICROSOFT_CLIENT_ID,
    secret: process.env.MICROSOFT_CLIENT_SECRET,
    authorize: `https://login.microsoftonline.com/${process.env.MICROSOFT_TENANT || "common"}/oauth2/v2.0/authorize`,
    token: `https://login.microsoftonline.com/${process.env.MICROSOFT_TENANT || "common"}/oauth2/v2.0/token`,
    profile: "https://graph.microsoft.com/oidc/userinfo",
    scope: "openid email profile",
  },
  facebook: {
    clientId: process.env.FACEBOOK_APP_ID,
    secret: process.env.FACEBOOK_APP_SECRET,
    authorize: "https://www.facebook.com/v23.0/dialog/oauth",
    token: "https://graph.facebook.com/v23.0/oauth/access_token",
    profile: "https://graph.facebook.com/me?fields=id,name,email",
    scope: "email,public_profile",
  },
};
function cookies(req) {
  return Object.fromEntries(
    String(req.headers.cookie || "")
      .split(";")
      .map((item) => item.trim().split("=").map(decodeURIComponent))
      .filter((parts) => parts.length === 2),
  );
}
function redirect(res, location, cookie) {
  res.writeHead(302, {
    Location: location,
    ...(cookie ? { "Set-Cookie": cookie } : {}),
  });
  res.end();
}
function cookie(name, value, maxAge = 600) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${appUrl.startsWith("https:") ? "; Secure" : ""}`;
}
function hash(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}
async function oauthRoute(req, res, url) {
  const match = url.pathname.match(
    /^\/auth\/(google|microsoft|facebook)(?:\/callback)?$/,
  );
  if (!match) return false;
  const provider = match[1],
    config = oauth[provider],
    callback = url.pathname.endsWith("/callback");
  if (!config.clientId || !config.secret) {
    redirect(
      res,
      `/login.html?error=${encodeURIComponent(`${provider} login is not configured yet.`)}`,
    );
    return true;
  }
  if (!callback) {
    const state = crypto.randomBytes(24).toString("hex"),
      params = new URLSearchParams({
        client_id: config.clientId,
        redirect_uri: `${appUrl}/auth/${provider}/callback`,
        response_type: "code",
        scope: config.scope,
        state,
      });
    redirect(
      res,
      `${config.authorize}?${params}`,
      cookie("oauth_state", `${provider}:${state}`),
    );
    return true;
  }
  const state = cookies(req).oauth_state;
  if (
    !state ||
    state !== `${provider}:${url.searchParams.get("state")}` ||
    !url.searchParams.get("code")
  ) {
    redirect(
      res,
      "/login.html?error=Login verification failed. Please try again.",
    );
    return true;
  }
  const tokenResponse = await fetch(config.token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.secret,
        redirect_uri: `${appUrl}/auth/${provider}/callback`,
        grant_type: "authorization_code",
        code: url.searchParams.get("code"),
      }),
    }),
    tokens = await tokenResponse.json();
  if (!tokenResponse.ok || !tokens.access_token)
    throw Error(`${provider} token exchange failed`);
  const profileResponse = await fetch(config.profile, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    }),
    profile = await profileResponse.json();
  if (!profileResponse.ok || (!profile.id && !profile.sub))
    throw Error(`${provider} profile request failed`);
  const providerId = String(profile.id || profile.sub),
    displayName = String(
      profile.name || profile.given_name || "Explorer",
    ).slice(0, 80),
    email = profile.email ? String(profile.email).slice(0, 320) : null,
    client = await pool.connect();
  try {
    await client.query("BEGIN");
    let account = (
      await client.query(
        `SELECT player_id FROM social_accounts WHERE provider=$1 AND provider_user_id=$2`,
        [provider, providerId],
      )
    ).rows[0];
    if (!account) {
      const playerId = crypto.randomUUID();
      await client.query(`INSERT INTO players(id,display_name) VALUES($1,$2)`, [
        playerId,
        displayName,
      ]);
      await client.query(
        `INSERT INTO social_accounts(provider,provider_user_id,player_id,email) VALUES($1,$2,$3,$4)`,
        [provider, providerId, playerId, email],
      );
      account = { player_id: playerId };
    }
    const token = crypto.randomBytes(32).toString("hex");
    await client.query(`DELETE FROM auth_sessions WHERE expires_at<NOW()`);
    await client.query(
      `INSERT INTO auth_sessions(token_hash,player_id,provider,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '30 days')`,
      [hash(token), account.player_id, provider],
    );
    await client.query("COMMIT");
    redirect(res, "/", cookie("cq_session", token, 2592000));
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return true;
}
function scoreCompletion(mission, program, elapsed) {
  const used = program.length;
  const compactIds = new Set([
    "ifBeacon",
    "ifWallLeft",
    "ifWallRight",
    "repeat2",
    "repeat3",
    "untilWall",
    "whileRed",
    "switchPath",
    "patrol2",
  ]);
  const compact = program.filter((id) => compactIds.has(id)).length;
  const advancedExpected = mission.id >= 5;
  const logic = Math.round(
    Math.min(100, (advancedExpected ? 45 : 75) + compact * 15),
  );
  const efficiency = Math.round(
    Math.min(100, (mission.recommended_blocks / Math.max(used, 1)) * 100),
  );
  const time = Math.round(
    Math.max(
      10,
      Math.min(100, (mission.target_seconds / Math.max(elapsed, 1)) * 100),
    ),
  );
  const points = Math.round(100 + logic * 2 + efficiency * 2.5 + time * 1.5);
  const stars = points >= 620 ? 3 : points >= 470 ? 2 : 1;
  return { logic, efficiency, time, points, stars };
}
async function authenticatedUser(req) {
  const token = cookies(req).cq_session;
  if (!token) return null;
  return (
    (
      await pool.query(
        `SELECT p.id,p.display_name,p.total_points,p.unlocked_mission,s.provider FROM auth_sessions s JOIN players p ON p.id=s.player_id WHERE s.token_hash=$1 AND s.expires_at>NOW()`,
        [hash(token)],
      )
    ).rows[0] || null
  );
}
async function api(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/auth/me") {
    const user = await authenticatedUser(req);
    return user
      ? json(res, 200, { authenticated: true, user })
      : json(res, 401, { authenticated: false });
  }
  if (req.method === "POST" && url.pathname === "/api/auth/logout") {
    const token = cookies(req).cq_session;
    if (token)
      await pool.query(`DELETE FROM auth_sessions WHERE token_hash=$1`, [
        hash(token),
      ]);
    res.setHeader("Set-Cookie", cookie("cq_session", "", 0));
    return json(res, 200, { ok: true });
  }
  if (req.method === "GET" && url.pathname === "/api/health") {
    await pool.query("SELECT 1");
    return json(res, 200, { ok: true, database: "connected" });
  }
  if (req.method === "GET" && url.pathname === "/api/missions") {
    const result = await pool.query(
      `SELECT id,title,concept,recommended_blocks,target_seconds FROM missions ORDER BY id`,
    );
    return json(res, 200, { missions: result.rows });
  }
  if (req.method === "GET" && url.pathname === "/api/progress") {
    const playerId = url.searchParams.get("playerId");
    if (!validId(playerId))
      return json(res, 400, { error: "Invalid player ID" });
    await pool.query(
      `INSERT INTO players(id) VALUES($1) ON CONFLICT DO NOTHING`,
      [playerId],
    );
    const p = await pool.query(
      `SELECT id,display_name,total_points,unlocked_mission,created_at,updated_at FROM players WHERE id=$1`,
      [playerId],
    );
    const c = await pool.query(
      `SELECT DISTINCT ON (mission_id) mission_id,stars,blocks_used,elapsed_seconds,points_awarded,completed_at FROM mission_completions WHERE player_id=$1 ORDER BY mission_id,points_awarded DESC`,
      [playerId],
    );
    const a = await pool.query(
      `SELECT COUNT(*)::int AS total_attempts,COUNT(*) FILTER(WHERE result='completed')::int AS successful_runs FROM mission_attempts WHERE player_id=$1`,
      [playerId],
    );
    const days = await pool.query(
      `SELECT DISTINCT completed_at::date AS day FROM mission_completions WHERE player_id=$1 ORDER BY day DESC`,
      [playerId],
    );
    let streak = 0,
      expected = new Date();
    expected.setHours(0, 0, 0, 0);
    if (days.rows[0]) {
      const latest = new Date(days.rows[0].day);
      if ((expected - latest) / 86400000 <= 1) {
        expected = latest;
        for (const row of days.rows) {
          const day = new Date(row.day);
          if (Math.round((expected - day) / 86400000) !== 0) break;
          streak++;
          expected.setDate(expected.getDate() - 1);
        }
      }
    }
    return json(res, 200, {
      player: p.rows[0],
      completions: c.rows,
      stats: {
        ...a.rows[0],
        streak_days: streak,
        completed_missions: c.rows.length,
      },
    });
  }
  if (req.method === "POST" && url.pathname === "/api/attempts") {
    const d = await body(req);
    if (!validId(d.playerId) || !Number.isInteger(d.missionId))
      return json(res, 400, { error: "Invalid attempt" });
    await pool.query(
      `INSERT INTO players(id) VALUES($1) ON CONFLICT DO NOTHING`,
      [d.playerId],
    );
    await pool.query(
      `INSERT INTO mission_attempts(player_id,mission_id,attempt_number,result,failure_reason,blocks_used,elapsed_seconds) VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [
        d.playerId,
        d.missionId,
        Math.max(1, d.attempt || 1),
        d.result || "started",
        d.failureReason || null,
        Math.max(0, d.blocksUsed || 0),
        Math.max(0, d.elapsedSeconds || 0),
      ],
    );
    return json(res, 201, { ok: true });
  }
  if (req.method === "POST" && url.pathname === "/api/completions") {
    const d = await body(req);
    if (
      !validId(d.playerId) ||
      !Number.isInteger(d.missionId) ||
      !Array.isArray(d.program) ||
      !d.program.length
    )
      return json(res, 400, { error: "Invalid completion" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO players(id) VALUES($1) ON CONFLICT DO NOTHING`,
        [d.playerId],
      );
      const m = (
        await client.query(`SELECT * FROM missions WHERE id=$1`, [d.missionId])
      ).rows[0];
      if (!m) throw Error("Mission not found");
      const elapsed = Math.max(
        0,
        Math.min(Number(d.elapsedSeconds) || 0, 86400),
      );
      const s = scoreCompletion(m, d.program, elapsed);
      await client.query(
        `INSERT INTO mission_completions(player_id,mission_id,attempt_number,blocks_used,elapsed_seconds,program,logic_score,efficiency_score,time_score,points_awarded,stars) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          d.playerId,
          d.missionId,
          Math.max(1, d.attempt || 1),
          d.program.length,
          elapsed,
          JSON.stringify(d.program),
          s.logic,
          s.efficiency,
          s.time,
          s.points,
          s.stars,
        ],
      );
      await client.query(
        `INSERT INTO mission_attempts(player_id,mission_id,attempt_number,result,blocks_used,elapsed_seconds) VALUES($1,$2,$3,'completed',$4,$5)`,
        [
          d.playerId,
          d.missionId,
          Math.max(1, d.attempt || 1),
          d.program.length,
          elapsed,
        ],
      );
      const next = Math.min(20, d.missionId + 1);
      const updated = (
        await client.query(
          `UPDATE players SET total_points=total_points+$2,unlocked_mission=GREATEST(unlocked_mission,$3),updated_at=NOW() WHERE id=$1 RETURNING total_points,unlocked_mission`,
          [d.playerId, s.points, next],
        )
      ).rows[0];
      await client.query("COMMIT");
      return json(res, 201, {
        ...s,
        totalPoints: updated.total_points,
        unlockedMission: updated.unlocked_mission,
      });
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }
  return false;
}
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/auth/")) {
      const handled = await oauthRoute(req, res, url);
      if (handled) return;
    }
    if (url.pathname.startsWith("/api/")) {
      const handled = await api(req, res, url);
      if (handled !== false) return;
      return json(res, 404, { error: "API route not found" });
    }
    if (authRequired && url.pathname === "/" && !(await authenticatedUser(req)))
      return redirect(res, "/login.html");
    const requested =
      url.pathname === "/"
        ? "index.html"
        : decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const file = path.resolve(root, requested);
    if (
      !file.startsWith(root) ||
      !fs.existsSync(file) ||
      fs.statSync(file).isDirectory()
    ) {
      res.writeHead(404);
      return res.end("Not found");
    }
    res.writeHead(200, {
      "Content-Type": types[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    fs.createReadStream(file).pipe(res);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) json(res, 500, { error: "Server error" });
  }
});
initialize()
  .then(() =>
    server.listen(port, () =>
      console.log(`CodeQuest running at http://localhost:${port}`),
    ),
  )
  .catch((error) => {
    console.error("Database initialization failed:", error.message);
    process.exitCode = 1;
  });
