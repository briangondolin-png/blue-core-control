import express from "express";
import path from "path";
import cors from "cors";
import { createServer as createViteServer } from "vite";
import firebaseConfig from "./firebase-applet-config.json";

/**
 * Blue Core Control · servidor
 *
 * Las apps de tus clientes (Dental Flow, StyleBot, donde-comer…) llaman a:
 *   GET  /api/config/:licenseKey   → ¿la licencia está activa? + tema y funciones
 *   POST /api/reports              → reporte de fallo o queja desde la app
 *
 * El servidor no usa credenciales de administrador: lee por la API REST de Firestore
 * solo dos colecciones públicas por clave (licenses/{clave} y configs/{clave}),
 * y crea reportes que las reglas validan. Todo lo demás (clientes, pagos, finanzas)
 * solo lo pueden leer los correos administradores desde el panel.
 */

const PROJECT = firebaseConfig.projectId;
const DATABASE = (firebaseConfig as any).firestoreDatabaseId || "(default)";
const API_KEY = firebaseConfig.apiKey;
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${DATABASE}/documents`;
const TZ = "America/Tijuana";
const GRACE_DAYS = 4; // del día 1 al 4 de atraso sigue funcionando; el 5 se suspende

// ---------- Firestore REST helpers ----------
type FsValue = Record<string, any>;
function decode(v: FsValue): any {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("mapValue" in v) return decodeFields(v.mapValue.fields || {});
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decode);
  return null;
}
const decodeFields = (f: Record<string, FsValue>) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, decode(v)]));
function encode(v: any): FsValue {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)])) } };
}

async function getDocREST(collection: string, id: string): Promise<any | null> {
  const r = await fetch(`${BASE}/${collection}/${encodeURIComponent(id)}?key=${API_KEY}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Firestore ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return decodeFields(j.fields || {});
}
async function createDocREST(collection: string, id: string, data: any) {
  const r = await fetch(`${BASE}/${collection}?documentId=${encodeURIComponent(id)}&key=${API_KEY}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields: encode(data).mapValue.fields }),
  });
  if (!r.ok) throw new Error(`Firestore ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

// ---------- Fechas (Tijuana) ----------
const todayTJ = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function daysLate(due: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due || "")) return 0;
  const d = (s: string) => { const [y, m, dd] = s.split("-").map(Number); return Date.UTC(y, m - 1, dd); };
  return Math.round((d(todayTJ()) - d(due)) / 864e5);
}

/** Estado real de la licencia: el atraso de 5 días o más cuenta como suspendida aunque nadie la haya suspendido a mano. */
function effectiveStatus(lic: any): { status: string; late: number; graceDaysLeft?: number; reason?: string } {
  const late = daysLate(lic.nextPaymentDate);
  if (lic.status === "suspended") return { status: "suspended", late, reason: "suspendida" };
  if (lic.status === "expired") return { status: "expired", late, reason: "expirada" };
  if (lic.status === "active" && lic.nextPaymentDate && late > GRACE_DAYS) return { status: "suspended", late, reason: "falta de pago" };
  if (lic.status === "active" && late > 0) return { status: "active", late, graceDaysLeft: GRACE_DAYS + 1 - late };
  return { status: lic.status || "active", late };
}

const KEY_RE = /^[A-Za-z0-9_\-]{4,64}$/;

const app = express();
const PORT = 3000;
app.use(cors());
app.use(express.json({ limit: "32kb" }));

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "Blue Core Control", today: todayTJ() }));

// ---------- API: estado de licencia + configuración remota ----------
app.get("/api/config/:licenseKey", async (req, res) => {
  const { licenseKey } = req.params;
  if (!KEY_RE.test(licenseKey || "")) {
    return res.status(400).json({ ok: false, success: false, status: "invalid", error: "Clave de licencia inválida." });
  }
  try {
    const lic = await getDocREST("licenses", licenseKey);
    if (!lic) {
      return res.status(404).json({ ok: false, success: false, status: "not_found", error: "Licencia no encontrada." });
    }
    const eff = effectiveStatus(lic);
    if (eff.status === "suspended" || eff.status === "expired") {
      return res.status(403).json({
        ok: false, success: false, status: eff.status,
        error: eff.status === "suspended" ? "Licencia suspendida" : "Suscripción expirada",
        message: eff.reason === "falta de pago"
          ? "El servicio está pausado por falta de pago. Contacta a soporte para reactivarlo."
          : "El acceso está pausado. Contacta a soporte.",
      });
    }
    const config = await getDocREST("configs", licenseKey).catch(() => null);
    return res.json({
      ok: true, success: true, status: eff.status, // "active" o "trial"
      licenseKey,
      graceDaysLeft: eff.graceDaysLeft ?? null,
      nextPaymentDate: lic.nextPaymentDate || null,
      tenant: { id: lic.tenantId, name: lic.name, appCode: lic.appCode, status: eff.status },
      theme: config?.theme || null,
      features: config?.features || {},
      resolvedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error("Error en /api/config:", error);
    return res.status(500).json({ ok: false, success: false, status: "error", error: "Error interno del servidor central." });
  }
});

// ---------- API: reporte de fallo o queja ----------
app.post("/api/reports", async (req, res) => {
  const { licenseKey, type, title, description, severity, deviceInfo } = req.body || {};
  if (!KEY_RE.test(licenseKey || "")) return res.status(400).json({ success: false, error: "Falta la clave de licencia (licenseKey)." });
  if (!["crash", "complaint", "bug"].includes(type)) return res.status(400).json({ success: false, error: "Tipo inválido: usa 'crash', 'complaint' o 'bug'." });
  if (!title || typeof title !== "string") return res.status(400).json({ success: false, error: "Falta el título del reporte." });
  try {
    const lic = await getDocREST("licenses", licenseKey);
    if (!lic) return res.status(404).json({ success: false, error: "Licencia no encontrada." });
    const id = `rep_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const report = {
      id, licenseKey, appCode: String(lic.appCode || ""),
      type, title: title.trim().slice(0, 120),
      description: String(description || "").trim().slice(0, 2000),
      severity: ["low", "medium", "high", "critical"].includes(severity) ? severity : "medium",
      status: "pending",
      deviceInfo: {
        os: String(deviceInfo?.os || "Web").slice(0, 40),
        version: String(deviceInfo?.version || "1.0").slice(0, 40),
        model: String(deviceInfo?.model || "Navegador").slice(0, 60),
      },
      createdAt: new Date().toISOString(),
    };
    await createDocREST("reports", id, report);
    return res.status(201).json({ success: true, message: "Reporte registrado correctamente.", report });
  } catch (error: any) {
    console.error("Error en /api/reports:", error);
    return res.status(500).json({ success: false, error: "Error interno al guardar el reporte." });
  }
});

app.use("/api", (_req, res) => res.status(404).json({ ok: false, error: "Ruta no encontrada" }));

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => res.sendFile(path.join(distPath, "index.html")));
  }
  app.listen(PORT, "0.0.0.0", () => console.log(`[Blue Core Control] Servidor escuchando en puerto ${PORT}`));
}

startServer();
