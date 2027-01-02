/**
 * Lüftungs-Card für Home Assistant
 * Vergleicht Innen- und Außenluft und zeigt, ob Lüften gerade sinnvoll ist.
 *
 * Entscheidend ist nicht die relative Feuchte (%), sondern die absolute
 * Wassermenge in der Luft (g/m³): Kalte Luft mit 90 % ist oft viel trockener
 * als warme Luft mit 60 %.
 *
 * Misst das Gerät drinnen auch CO₂ oder Feinstaub (PM2,5), zählt das mit:
 * Verbrauchte Luft muss raus, auch wenn es draußen feucht oder heiß ist.
 */

const DEFAULTS = {
  name: "Lüften",
  humidity_min: 40, // darunter gilt die Raumluft als zu trocken (%)
  humidity_max: 60, // darüber gilt sie als zu feucht (%)
  temp_max: 25, // darüber wird Kühlen durch Lüften empfohlen (°C)
  min_diff: 1, // Unterschied in g/m³, ab dem Lüften etwas bringt
  co2_max: 1000, // darüber ist die Luft verbraucht (ppm)
  pm25_max: 25, // darüber ist zu viel Feinstaub in der Luft (µg/m³)
};

/* ---------- Physik & Entscheidung (ohne Oberfläche) ---------- */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Sättigungsdampfdruck in hPa (Magnus-Formel)
const saturation = (t) => 6.112 * Math.exp((17.62 * t) / (243.12 + t));

// Wassergehalt der Luft in g/m³
const absoluteHumidity = (t, rh) =>
  (216.7 * (rh / 100) * saturation(t)) / (273.15 + t);

const airingTime = (tOut) =>
  tOut < 5 ? "Etwa 5 Minuten" : tOut < 12 ? "Etwa 10 Minuten" : tOut < 18 ? "Etwa 15 Minuten" : "Etwa 30 Minuten";

/**
 * Urteil nur nach Temperatur und Feuchte.
 * Liefert level ("closed" | "maybe" | "now") und score 0–100.
 * Die Zeigerposition liegt immer in der Zone des Urteils:
 * closed 0–33, maybe 33–67, now 67–100.
 */
function evaluateClimate(tIn, rhIn, tOut, rhOut, c) {
  const ahIn = absoluteHumidity(tIn, rhIn);
  const ahOut = absoluteHumidity(tOut, rhOut);
  const diff = ahIn - ahOut; // positiv = draußen trockener

  const base = { ahIn, ahOut, diff };
  const now = (strength, title, text) => ({ ...base, level: "now", score: 72 + 24 * clamp(strength, 0, 1), title, text });
  const maybe = (pos, title, text) => ({ ...base, level: "maybe", score: 37 + 26 * clamp(pos, 0, 1), title, text });
  const closed = (strength, title, text) => ({ ...base, level: "closed", score: 28 - 24 * clamp(strength, 0, 1), title, text });

  const humid = rhIn > c.humidity_max;
  const dry = rhIn < c.humidity_min;
  const warm = tIn > c.temp_max;

  if (humid && diff >= c.min_diff)
    return now((rhIn - c.humidity_max) / 15, "Jetzt lüften",
      `Drinnen ist es zu feucht, draußen ist die Luft trockener. ${airingTime(tOut)} querlüften.`);
  if (humid)
    return closed(-diff / 4, "Fenster zu lassen",
      "Drinnen ist es zu feucht, aber die Außenluft ist kaum trockener oder sogar feuchter. Lüften hilft gerade nicht.");
  if (tOut > tIn && tOut > c.temp_max)
    return closed((tOut - tIn) / 8, "Fenster zu lassen",
      "Draußen ist es wärmer als drinnen. Lüften würde den Raum aufheizen.");
  if (warm && tOut <= tIn - 2 && diff > -c.min_diff)
    return now((tIn - c.temp_max) / 5, "Jetzt lüften",
      "Drinnen ist es zu warm, draußen ist es kühler. Fenster auf zum Abkühlen.");
  if (diff <= -c.min_diff && !dry)
    return closed(-diff / 4, "Fenster zu lassen",
      "Die Außenluft enthält mehr Wasser. Lüften würde den Raum feuchter machen.");
  if (dry && diff >= c.min_diff)
    return closed((c.humidity_min - rhIn) / 15, "Besser nicht lüften",
      "Die Raumluft ist schon trocken und würde noch trockener. Für frische Luft nur kurz stoßlüften.");
  if (dry)
    return maybe(0.5, "Lüften möglich",
      "Die Raumluft ist trocken. Lüften macht sie nicht trockener.");
  return maybe((rhIn - c.humidity_min) / Math.max(1, c.humidity_max - c.humidity_min), "Lüften möglich", "");
}

/**
 * Gesamturteil. Luftwerte, die nicht gemessen werden, sind NaN und zählen
 * nicht mit (jeder Vergleich mit NaN ist falsch).
 */
function evaluate(tIn, rhIn, tOut, rhOut, air, c) {
  const climate = evaluateClimate(tIn, rhIn, tOut, rhOut, c);
  const { co2, pmIn, pmOut } = air;
  const highCo2 = co2 > c.co2_max;
  const dustyOutside = pmOut > c.pm25_max && !(pmOut < pmIn);
  const highDust = pmIn > c.pm25_max && !(pmOut >= pmIn);

  if (highCo2 || highDust) {
    const cause = highCo2 && highDust ? "Zu viel CO₂ und Feinstaub" : highCo2 ? "Zu viel CO₂" : "Zu viel Feinstaub";
    const strength = Math.max(highCo2 ? co2 / c.co2_max - 1 : 0, highDust ? pmIn / c.pm25_max - 1 : 0);
    const advice =
      climate.level === "closed" || dustyOutside ? "Etwa 5 Minuten stoßlüften, dann Fenster wieder zu."
        : climate.level === "now" ? climate.text
          : `${airingTime(tOut)} querlüften.`;
    return {
      ...climate,
      level: "now",
      score: Math.max(climate.score, 72 + 24 * clamp(strength, 0, 1)),
      title: "Jetzt lüften",
      text: `${cause} in der Raumluft. ${advice}`,
    };
  }
  if (dustyOutside && climate.level !== "closed")
    return {
      ...climate, level: "closed", score: 16, title: "Fenster zu lassen",
      text: "Draußen ist viel Feinstaub in der Luft. Lüften würde ihn hereinholen.",
    };
  // Steigendes CO₂ schiebt den Zeiger schon vor dem Grenzwert Richtung „Jetzt lüften“
  if (climate.level === "maybe" && co2 > 0)
    return { ...climate, score: Math.max(climate.score, 37 + 26 * clamp((co2 - 500) / Math.max(1, c.co2_max - 500), 0, 1)) };
  return climate;
}

/* ---------- Werte aus Home Assistant lesen ---------- */

const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));

// Unterstützt sensor.*, weather.* und climate.*
function readValue(hass, entityId, kind) {
  const s = hass.states[entityId];
  if (!s || s.state === "unavailable" || s.state === "unknown") return NaN;
  const a = s.attributes;
  const domain = entityId.split(".")[0];
  let value, unit;
  if (domain === "weather") {
    value = num(a[kind]);
    unit = a.temperature_unit;
  } else if (domain === "climate") {
    value = num(a[`current_${kind}`]);
    unit = hass.config?.unit_system?.temperature;
  } else {
    value = num(s.state);
    unit = a.unit_of_measurement;
  }
  return kind === "temperature" && unit === "°F" ? ((value - 32) * 5) / 9 : value;
}

// Entitäten eines Geräts. Diagnosewerte (z. B. Chip-Temperatur) und
// ausgeblendete Entitäten zählen nicht.
const deviceEntities = (hass, deviceId) =>
  Object.values(hass.entities || {})
    .filter((e) => e.device_id === deviceId && !e.entity_category && !e.hidden)
    .map((e) => e.entity_id);

// Passenden Messwert unter den Entitäten eines Geräts finden
function findEntity(hass, ids, kind) {
  const attributes = (id) => hass.states[id]?.attributes || {};
  return (
    ids.find((id) => id.startsWith("sensor.") && attributes(id).device_class === kind) ||
    ids.find((id) => id.startsWith("climate.") && attributes(id)[`current_${kind}`] != null) ||
    ids.find((id) => id.startsWith("weather.") && attributes(id)[kind] != null)
  );
}

/* ---------- Karte ---------- */

const ENTITIES = [
  ["indoor_temperature", "temperature", "Innentemperatur"],
  ["indoor_humidity", "humidity", "Luftfeuchtigkeit innen"],
  ["outdoor_temperature", "temperature", "Außentemperatur"],
  ["outdoor_humidity", "humidity", "Luftfeuchtigkeit außen"],
];

// Werden berücksichtigt, wenn vorhanden
const OPTIONAL = [
  ["indoor_co2", "carbon_dioxide", "CO₂ innen"],
  ["indoor_pm25", "pm25", "Feinstaub (PM2,5) innen"],
  ["outdoor_pm25", "pm25", "Feinstaub (PM2,5) außen"],
];
const ALL = [...ENTITIES, ...OPTIONAL];

// "indoor_temperature" -> "indoor_device"
const deviceKey = (key) => `${key.split("_")[0]}_device`;

const LABELS = {
  name: "Name",
  indoor_device: "Gerät drinnen",
  outdoor_device: "Gerät draußen (Sensor oder Wetterdienst)",
  humidity_min: "Untere Feuchtegrenze (%)",
  humidity_max: "Obere Feuchtegrenze (%)",
  temp_max: "Zu warm ab (°C)",
  min_diff: "Mindestunterschied (g/m³)",
  co2_max: "Zu viel CO₂ ab (ppm)",
  pm25_max: "Zu viel Feinstaub ab (µg/m³)",
  ...Object.fromEntries(ALL.map(([key, , label]) => [key, label])),
};

const polar = (score, r) => {
  const a = Math.PI * (1 - score / 100);
  return [120 + r * Math.cos(a), 116 - r * Math.sin(a)];
};
const arc = (from, to, r = 96) => {
  const [x1, y1] = polar(from, r);
  const [x2, y2] = polar(to, r);
  return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
};

const TEMPLATE = `
<style>
  :host { --closed: #2a78d6; --maybe: #eda100; --now: #0a8f0a; display: block; }
  ha-card { padding: 16px; height: 100%; box-sizing: border-box; color: var(--primary-text-color); }
  .name { font-size: 16px; font-weight: 500; }
  .content { max-width: 420px; margin: 0 auto; }
  svg { display: block; width: 100%; max-width: 300px; margin: 4px auto 0; }
  .zone { fill: none; stroke-width: 16; opacity: .28; transition: opacity .4s; }
  .zone.closed { stroke: var(--closed); }
  .zone.maybe { stroke: var(--maybe); }
  .zone.now { stroke: var(--now); }
  .zone.active { opacity: 1; }
  .needle { transform-origin: 120px 116px; transition: transform .8s ease-out; fill: var(--primary-text-color); }
  .scale { display: flex; justify-content: space-between; max-width: 300px; margin: 6px auto 0;
           font-size: 12px; color: var(--secondary-text-color); }
  .title { font-size: 24px; line-height: 1.25; font-weight: 600; text-align: center; margin: 14px 0 4px; }
  .text { font-size: 14px; line-height: 1.45; text-align: center; margin: 0 auto; max-width: 36ch; text-wrap: balance; }
  table { width: 100%; color: inherit; border-collapse: collapse; margin-top: 18px; font-size: 14px; font-variant-numeric: tabular-nums; }
  th { font-weight: 400; text-align: left; color: var(--secondary-text-color); }
  td, thead th:not(:first-child) { text-align: right; }
  th, td { padding: 7px 0; }
  tbody tr { border-top: 1px solid var(--divider-color); }
  tbody td { font-weight: 500; white-space: nowrap; padding-left: 12px; }
  .message { font-size: 14px; line-height: 1.5; margin: 12px 0 0; white-space: pre-line; overflow-wrap: anywhere; }
  [hidden] { display: none !important; }
  @media (prefers-reduced-motion: reduce) { .needle, .zone { transition: none; } }
</style>
<ha-card>
  <div class="name"></div>
  <div class="message" hidden></div>
  <div class="content" hidden>
    <svg viewBox="0 0 240 126" role="img">
      <path class="zone closed" d="${arc(0, 32.7)}"/>
      <path class="zone maybe" d="${arc(33.9, 66.1)}"/>
      <path class="zone now" d="${arc(67.3, 100)}"/>
      <g class="needle"><path d="M44 116L120 111.5V120.5Z"/><circle cx="120" cy="116" r="8"/></g>
    </svg>
    <div class="scale"><span>Zu lassen</span><span>Möglich</span><span>Jetzt lüften</span></div>
    <div class="title"></div>
    <p class="text"></p>
    <table>
      <thead><tr><th></th><th>Drinnen</th><th>Draußen</th></tr></thead>
      <tbody>
        <tr><th>Temperatur</th><td id="tIn"></td><td id="tOut"></td></tr>
        <tr><th>Luftfeuchtigkeit</th><td id="rhIn"></td><td id="rhOut"></td></tr>
        <tr><th>Wasser in der Luft</th><td id="ahIn"></td><td id="ahOut"></td></tr>
        <tr id="co2Row"><th>CO₂</th><td id="co2In"></td><td>–</td></tr>
        <tr id="pmRow"><th>Feinstaub (PM2,5)</th><td id="pmIn"></td><td id="pmOut"></td></tr>
      </tbody>
    </table>
  </div>
</ha-card>`;

class LueftungsCard extends HTMLElement {
  static getStubConfig(hass) {
    const devices = [...new Set(Object.values(hass.entities || {}).map((e) => e.device_id).filter(Boolean))];
    const complete = (domain) =>
      devices.find((d) => {
        const ids = deviceEntities(hass, d);
        return ["temperature", "humidity"].every((kind) => findEntity(hass, ids, kind)?.startsWith(`${domain}.`));
      });
    return { indoor_device: complete("sensor") || "", outdoor_device: complete("weather") || "" };
  }

  static getConfigForm() {
    const device = (name) => ({
      name,
      selector: {
        device: {
          entity: [
            { domain: "sensor", device_class: "temperature" },
            { domain: "sensor", device_class: "humidity" },
            { domain: "climate" },
            { domain: "weather" },
          ],
        },
      },
    });
    const entity = ([name, kind]) => ({
      name,
      selector: { entity: { filter: [{ domain: "sensor", device_class: kind }, { domain: "weather" }, { domain: "climate" }] } },
    });
    const airSensor = ([name, kind]) => ({
      name,
      selector: { entity: { filter: [{ domain: "sensor", device_class: kind }] } },
    });
    const number = (name, min, max, step) => ({ name, selector: { number: { min, max, step, mode: "box" } } });
    return {
      schema: [
        { name: "name", selector: { text: {} } },
        device("indoor_device"),
        device("outdoor_device"),
        {
          type: "expandable", name: "", flatten: true, title: "Einzelne Sensoren wählen (optional)",
          schema: [...ENTITIES.map(entity), ...OPTIONAL.map(airSensor)],
        },
        {
          type: "expandable", name: "", flatten: true, title: "Grenzwerte", schema: [
            number("humidity_min", 0, 100, 1),
            number("humidity_max", 0, 100, 1),
            number("temp_max", 15, 40, 0.5),
            number("min_diff", 0, 10, 0.1),
            number("co2_max", 500, 5000, 50),
            number("pm25_max", 1, 500, 1),
          ],
        },
      ],
      computeLabel: (s) => LABELS[s.name],
    };
  }

  setConfig(config) {
    const merged = { ...DEFAULTS };
    for (const [k, v] of Object.entries(config)) if (v !== null && v !== undefined && v !== "") merged[k] = v;
    for (const k of Object.keys(DEFAULTS).filter((k) => k !== "name")) {
      merged[k] = Number(merged[k]);
      if (Number.isNaN(merged[k])) throw new Error(`${k} muss eine Zahl sein`);
    }
    if (merged.humidity_min >= merged.humidity_max) throw new Error("humidity_min muss kleiner als humidity_max sein");
    this._config = merged;
    this._seen = undefined;
    this._registry = undefined;
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  getCardSize() { return 7; }
  getGridOptions() { return { columns: 12, min_columns: 6 }; }

  // Einzeln gewählte Sensoren haben Vorrang vor dem Gerät
  _entityIds() {
    const c = this._config;
    const hass = this._hass;
    if (!this._registry || this._registry !== hass.entities) {
      this._registry = hass.entities;
      this._devices = {};
      for (const key of ["indoor_device", "outdoor_device"])
        this._devices[key] = c[key] ? deviceEntities(hass, c[key]) : [];
    }
    return ALL.map(([key, kind]) => c[key] || findEntity(hass, this._devices[deviceKey(key)], kind));
  }

  _render() {
    const c = this._config;
    const hass = this._hass;
    if (!c || !hass) return;

    // hass ändert sich ständig – nur bei neuen Werten der eigenen Sensoren zeichnen
    const ids = this._entityIds();
    const seen = ids.map((id) => hass.states[id]);
    if (this._seen && seen.every((s, i) => s === this._seen[i])) return;
    this._seen = seen;

    if (!this.shadowRoot) this.attachShadow({ mode: "open" }).innerHTML = TEMPLATE;
    const $ = (sel) => this.shadowRoot.querySelector(sel);
    $(".name").textContent = c.name;

    const values = ALL.map(([, kind], i) => (ids[i] ? readValue(hass, ids[i], kind) : NaN));
    const problems = ENTITIES.map(([key, , label], i) => {
      if (Number.isFinite(values[i])) return "";
      if (ids[i]) return `${label}: kein Wert von ${hass.states[ids[i]]?.attributes.friendly_name || ids[i]}`;
      return `${label}: ${c[deviceKey(key)] ? "beim gewählten Gerät nicht gefunden" : "noch kein Gerät gewählt"}`;
    }).filter(Boolean);
    $(".message").hidden = !problems.length;
    $(".content").hidden = !!problems.length;
    if (problems.length) {
      $(".message").textContent = problems.join("\n");
      return;
    }

    const [tIn, rhIn, tOut, rhOut, co2, pmIn, pmOut] = values;
    const r = evaluate(tIn, rhIn, tOut, rhOut, { co2, pmIn, pmOut }, c);

    const lang = hass.locale?.language || "de";
    const fmt = (v, digits) => v.toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    const fahrenheit = hass.config?.unit_system?.temperature === "°F";
    const temp = (t) => (fahrenheit ? `${fmt((t * 9) / 5 + 32, 1)} °F` : `${fmt(t, 1)} °C`);

    for (const z of ["closed", "maybe", "now"]) $(`.zone.${z}`).classList.toggle("active", z === r.level);
    $(".needle").style.transform = `rotate(${r.score * 1.8}deg)`;
    $("svg").setAttribute("aria-label", `Lüftungsskala: ${r.title}`);
    $(".title").textContent = r.title;
    $(".text").textContent = r.text;
    $(".text").hidden = !r.text;
    $("#tIn").textContent = temp(tIn);
    $("#tOut").textContent = temp(tOut);
    $("#rhIn").textContent = `${fmt(rhIn, 0)} %`;
    $("#rhOut").textContent = `${fmt(rhOut, 0)} %`;
    $("#ahIn").textContent = `${fmt(r.ahIn, 1)} g/m³`;
    $("#ahOut").textContent = `${fmt(r.ahOut, 1)} g/m³`;

    const optional = (v, unit) => (Number.isFinite(v) ? `${fmt(v, 0)} ${unit}` : "–");
    const [co2Id, pmInId, pmOutId] = ids.slice(ENTITIES.length);
    $("#co2Row").hidden = !co2Id;
    $("#pmRow").hidden = !pmInId && !pmOutId;
    $("#co2In").textContent = optional(co2, "ppm");
    $("#pmIn").textContent = optional(pmIn, "µg/m³");
    $("#pmOut").textContent = optional(pmOut, "µg/m³");
  }
}

if (!customElements.get("lueftungs-card")) customElements.define("lueftungs-card", LueftungsCard);

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "lueftungs-card"))
  window.customCards.push({
    type: "lueftungs-card",
    name: "Lüftungs-Card",
    description: "Vergleicht Innen- und Außenluft und zeigt, ob Lüften sinnvoll ist.",
    preview: true,
  });
