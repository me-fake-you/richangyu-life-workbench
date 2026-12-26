import { getChatGPTUser } from "../../chatgpt-auth";
import { ensureAdvancedSchema } from "../../../lib/advanced-store";
import { addAuditLog, addLifeEventVersion, readLifeEvent } from "../../../lib/event-history";
import { getLifeBindings } from "../../../lib/life-store";

function text(value: unknown, max = 5000) {
  return String(value ?? "").trim().slice(0, max);
}

async function requireMobileUser() {
  const user = await getChatGPTUser();
  if (!user) {
    return Response.json({ error: "需要重新授权手机 App。" }, { status: 401 });
  }
  return user;
}

function mapEvent(row: Record<string, unknown>) {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    kind: row.kind,
    mood: row.mood,
    happenedAt: row.happened_at,
    recordStatus: row.record_status,
  };
}

export async function GET() {
  try {
    const user = await requireMobileUser();
    if (user instanceof Response) return user;
    await ensureAdvancedSchema();
    const { DB } = getLifeBindings();
    const [
      records,
      schedules,
      todayRecords,
      totalRecords,
      inboxPending,
      activeCheckin,
      recentCheckins,
    ] = await DB.batch([
      DB.prepare(
        `SELECT id, title, content, kind, mood, happened_at, record_status
         FROM life_events
         WHERE deleted_at IS NULL AND is_private = 0
           AND record_status != 'checkin_running'
         ORDER BY happened_at DESC LIMIT 50`,
      ),
      DB.prepare(
        `SELECT id, title, category, start_at, end_at, place, note, status
         FROM schedule_events
         WHERE datetime(end_at) >= datetime('now', '-1 day')
         ORDER BY start_at ASC LIMIT 80`,
      ),
      DB.prepare(
        `SELECT COUNT(*) AS count FROM life_events
         WHERE deleted_at IS NULL AND is_private=0 AND record_status != 'checkin_running'
           AND date(happened_at, '+8 hours') = date('now', '+8 hours')`,
      ),
      DB.prepare(
        `SELECT COUNT(*) AS count FROM life_events
         WHERE deleted_at IS NULL AND is_private=0 AND record_status != 'checkin_running'`,
      ),
      DB.prepare("SELECT COUNT(*) AS count FROM inbox_items WHERE status != '已归档'"),
      DB.prepare(
        `SELECT id, title, content, kind, mood, happened_at, record_status
         FROM life_events
         WHERE deleted_at IS NULL AND is_private=0 AND record_status = 'checkin_running'
         ORDER BY happened_at DESC LIMIT 1`,
      ),
      DB.prepare(
        `SELECT id, title, content, kind, mood, happened_at, record_status
         FROM life_events
         WHERE deleted_at IS NULL AND is_private=0 AND kind = '打卡'
           AND record_status != 'checkin_running'
         ORDER BY happened_at DESC LIMIT 20`,
      ),
    ]);
    const count = (result: D1Result<unknown>) =>
      Number((result.results[0] as { count?: number } | undefined)?.count ?? 0);
    const activeRow = activeCheckin.results[0] as Record<string, unknown> | undefined;

    return Response.json({
      user,
      summary: {
        todayRecords: count(todayRecords),
        totalRecords: count(totalRecords),
        inboxPending: count(inboxPending),
        upcomingSchedules: schedules.results.length,
      },
      activeCheckin: activeRow ? mapEvent(activeRow) : null,
      recentCheckins: recentCheckins.results.map((row) => mapEvent(row)),
      records: records.results.map((row) => mapEvent(row)),
      schedules: schedules.results.map((row) => ({
        id: row.id,
        title: row.title,
        category: row.category,
        startAt: row.start_at,
        endAt: row.end_at,
        place: row.place,
        note: row.note,
        status: row.status,
      })),
      serverTime: new Date().toISOString(),
    },{headers:{"cache-control":"private, no-store","x-content-type-options":"nosniff"}});
  } catch {
    return Response.json(
      { error: "暂时无法同步，请检查网络并重试。" },
      { status: 503, headers: { "cache-control": "private, no-store" } },
    );
  }
}

export async function POST(request: Request) {
  try {
    if (request.headers.get("origin") !== new URL(request.url).origin ||
        request.headers.get("sec-fetch-site") === "cross-site") {
      return Response.json({error:"请从工作台内提交。"},{status:403});
    }
    const user = await requireMobileUser();
    if (user instanceof Response) return user;
    const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json") {
      return Response.json({error:"请使用 JSON 提交。"},{status:415});
    }
    if (Number(request.headers.get("content-length")) > 65536) {
      return Response.json({error:"内容太长，请缩短后提交。"},{status:413});
    }
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > 65536) {
      return Response.json({error:"内容太长，请缩短后提交。"},{status:413});
    }
    let decoded: unknown;
    try { decoded = JSON.parse(raw); } catch { decoded = null; }
    if (!decoded || Array.isArray(decoded) || typeof decoded !== "object") {
      return Response.json({error:"未能读取操作内容，请重新提交。"},{status:400});
    }
    const body = decoded as Record<string, unknown>;
    if (typeof body.action !== "string" || body.action.length > 40 ||
        Object.values(body).some(value => value !== null && typeof value === "object")) {
      return Response.json({error:"操作格式不正确，请刷新后重试。"},{status:400});
    }
    if(body.expectedAccount!==undefined&&body.expectedAccount!==user.email)
      return Response.json({error:"账号已经切换，请刷新。"},{status:409});
    await ensureAdvancedSchema();
    const { DB } = getLifeBindings();
    const action = text(body.action, 40);
    const deviceId = text(body.deviceId, 120);

    if (action === "checkin.start") {
      const running = await DB.prepare(
        `SELECT id FROM life_events
         WHERE deleted_at IS NULL AND is_private=0 AND record_status = 'checkin_running'
         ORDER BY happened_at DESC LIMIT 1`,
      ).first<{ id: string }>();
      if (running) return Response.json({ id: running.id, alreadyRunning: true });

      const id = crypto.randomUUID();
      const title = text(body.title, 120) || "专注打卡";
      const startedAt = new Date().toISOString();
      const started=await DB.prepare(
        `INSERT INTO life_events
         (id, title, content, kind, mood, energy, tags, person, place, project,
          is_private, happened_at, record_status)
         SELECT ?, ?, '', '打卡', '进行中', 3, '["手机打卡"]', '', '', '', 0, ?, 'checkin_running'
         WHERE NOT EXISTS (SELECT 1 FROM life_events WHERE deleted_at IS NULL AND is_private=0 AND record_status='checkin_running')`,
      ).bind(id, title, startedAt).run();
      if(!started.meta.changes)return Response.json({error:"已有进行中的打卡，请刷新。"},{status:409});
      const created = await readLifeEvent(DB, id);
      if (created) {
        await addLifeEventVersion(DB, created, { changeNote: "手机 App 开始打卡", deviceId });
        await addAuditLog(DB, {
          action: "checkin.start",
          entityType: "life_event",
          entityId: id,
          deviceId,
          detail: { source: "android-native" },
        });
      }
      return Response.json({ id, startedAt }, { status: 201 });
    }

    if (action === "checkin.stop") {
      const requestedId = text(body.id, 100);
      const running = requestedId
        ? await DB.prepare(
            `SELECT id, title, happened_at FROM life_events
             WHERE id = ? AND is_private=0 AND deleted_at IS NULL AND record_status = 'checkin_running'`,
          ).bind(requestedId).first<{ id: string; title: string; happened_at: string }>()
        : await DB.prepare(
            `SELECT id, title, happened_at FROM life_events
             WHERE deleted_at IS NULL AND is_private=0 AND record_status = 'checkin_running'
             ORDER BY happened_at DESC LIMIT 1`,
          ).first<{ id: string; title: string; happened_at: string }>();
      if (!running) {
        return Response.json({ error: "当前没有正在进行的打卡。" }, { status: 404 });
      }
      const startedAt = new Date(running.happened_at);
      const duration = Math.max(1, Math.round((Date.now() - startedAt.getTime()) / 60000));
      const note = text(body.note, 1000);
      const content = `完成 ${duration} 分钟${note ? `。${note}` : "。"}`;
      const stopped=await DB.prepare(
        `UPDATE life_events
         SET content = ?, mood = '完成', record_status = 'published', revision=revision+1, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND deleted_at IS NULL AND is_private=0 AND record_status='checkin_running'`,
      ).bind(content, running.id).run();
      if(!stopped.meta.changes)return Response.json({error:"打卡已结束或已变化，请刷新。"},{status:409});
      const updated = await readLifeEvent(DB, running.id);
      if (updated) {
        await addLifeEventVersion(DB, updated, { changeNote: "手机 App 结束打卡", deviceId });
        await addAuditLog(DB, {
          action: "checkin.stop",
          entityType: "life_event",
          entityId: running.id,
          deviceId,
          detail: { source: "android-native", duration },
        });
      }
      return Response.json({ id: running.id, duration });
    }

    if (action === "event.create") {
      const title = text(body.title, 200);
      const content = text(body.content, 5000);
      if (!title && !content) {
        return Response.json({ error: "请填写记录内容。" }, { status: 400 });
      }
      const id = crypto.randomUUID();
      const when = new Date(text(body.happenedAt) || Date.now());
      if(!Number.isFinite(when.getTime()))return Response.json({error:"记录时间不正确。"},{status:422});
      const happenedAt = when.toISOString();
      await DB.prepare(
        `INSERT INTO life_events
         (id, title, content, kind, mood, energy, tags, person, place, project,
          is_private, happened_at)
         VALUES (?, ?, ?, ?, ?, 3, '[]', '', ?, '', 0, ?)`,
      ).bind(
        id,
        title,
        content,
        text(body.kind, 30) || "生活",
        text(body.mood, 20) || "平静",
        text(body.place, 200),
        happenedAt,
      ).run();
      const created = await readLifeEvent(DB, id);
      if (created) {
        await addLifeEventVersion(DB, created, { changeNote: "手机 App 创建", deviceId });
        await addAuditLog(DB, {
          action: "event.create",
          entityType: "life_event",
          entityId: id,
          deviceId,
          detail: { source: "android-native" },
        });
      }
      return Response.json({ id }, { status: 201 });
    }

    if (action === "schedule.create") {
      const title = text(body.title, 200);
      const start = new Date(text(body.startAt));
      const end = new Date(text(body.endAt));
      if (!title || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        return Response.json({ error: "请填写正确的日程名称和时间。" }, { status: 400 });
      }
      const id = crypto.randomUUID();
      if(end<=start)return Response.json({error:"结束时间要晚于开始时间。"},{status:422});
      const endAt = end;
      await DB.batch([
        DB.prepare(
          `INSERT INTO schedule_events
           (id, title, category, start_at, end_at, place, person, project,
            note, repeat_rule, status, planned_minutes, actual_minutes)
           VALUES (?, ?, ?, ?, ?, ?, '', '', ?, '不重复', '计划中', ?, 0)`,
        ).bind(
          id,
          title,
          text(body.category, 30) || "日程",
          start.toISOString(),
          endAt.toISOString(),
          text(body.place, 200),
          text(body.note, 2000),
          Math.max(1, Math.round((endAt.getTime() - start.getTime()) / 60000)),
        ),
        DB.prepare(
          `INSERT INTO schedule_rule_settings
           (schedule_id, reminder_minutes, custom_interval, custom_unit, weekdays)
           VALUES (?, 10, 1, 'week', '[]')`,
        ).bind(id),
      ]);
      return Response.json({ id }, { status: 201 });
    }

    if (action === "inbox.create") {
      const content = text(body.content, 5000);
      if (!content) {
        return Response.json({ error: "请填写收件箱内容。" }, { status: 400 });
      }
      const id = crypto.randomUUID();
      await DB.prepare(
        "INSERT INTO inbox_items (id, content, source_type) VALUES (?, ?, '文字')",
      ).bind(id, content).run();
      return Response.json({ id }, { status: 201 });
    }

    return Response.json({ error: "不支持的手机操作。" }, { status: 400 });
  } catch {
    return Response.json(
      { error: "未能确认保存结果，请先同步核对，再决定是否重试。" },
      { status: 503, headers: { "cache-control": "private, no-store" } },
    );
  }
}
