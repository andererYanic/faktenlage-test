/* Faktenlage – Web-App ohne Server: liest den statischen Export (Ordner daten/). Kein Tracking, keine Cookies. */
"use strict";

const DATEN = "daten/";
const cache = new Map();
const $main = () => document.getElementById("inhalt");

// ---------- Hilfen ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slug = (s) => String(s ?? "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// Datums- und Zahlenformat folgt der gewählten Sprache (Arabisch mit westlichen Ziffern wie in den Texten)
const LOC = () => ({ de: "de-DE", einfach: "de-DE", ar: "ar-u-nu-latn" }[SPRACHE] || SPRACHE);
const datum = (d) => (d ? new Date(d).toLocaleDateString(LOC(), { day: "numeric", month: "short", year: "numeric" }) : "");
const zahl = (n) => Number(n || 0).toLocaleString(LOC());

async function lade(pfad) {
  if (cache.has(pfad)) return cache.get(pfad);
  const p = fetch(DATEN + pfad, TEST ? { cache: "no-cache" } : undefined).then(async (r) => {
    if (!r.ok) throw new Error(r.status === 404 ? "nicht gefunden" : "HTTP " + r.status);
    if (!TEST) return r.json();
    return JSON.parse(new TextDecoder().decode(await entschluesseln(await r.arrayBuffer())));
  });
  cache.set(pfad, p);
  p.catch(() => cache.delete(pfad));
  return p;
}

// ---------- Geschlossener Test (zugang.json vorhanden): Daten sind verschlüsselt, Passwort nötig ----------
// Der Schlüssel entsteht im Browser aus dem Passwort (PBKDF2-SHA256) und bleibt auf diesem Gerät.
let TEST = null, TEST_KEY = null;
const KEY_SPEICHER = "faktenlage-testschluessel";
const b64bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
async function entschluesseln(buf) {
  const u = new Uint8Array(buf);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, TEST_KEY, u.slice(12));
}
async function testPruefen() {
  if (TEST !== null) return;
  TEST = await fetch("zugang.json").then((r) => (r.ok ? r.json() : false)).catch(() => false);
  if (!TEST) return;
  const roh = sessionStorage.getItem(KEY_SPEICHER) || localStorage.getItem(KEY_SPEICHER);
  if (roh) {
    TEST_KEY = await crypto.subtle.importKey("raw", b64bytes(roh), "AES-GCM", false, ["decrypt"]);
    if (!(await keyPasst())) { TEST_KEY = null; sessionStorage.removeItem(KEY_SPEICHER); localStorage.removeItem(KEY_SPEICHER); }
  }
}
async function keyPasst() {
  try { await entschluesseln(b64bytes(TEST.pruef).buffer); return true; } catch { return false; }
}
function anmeldung(fehlerText = "") {
  $main().innerHTML = `<h1>Faktenlage – Test</h1>
    <p>Diese Fassung ist nur für einen kleinen Kreis zum Testen. Bitte das Passwort eingeben, das du bekommen hast.</p>
    <form id="anmelden" class="suche"><label class="sr-only" for="pw">Passwort</label>
      <input id="pw" type="password" autocomplete="current-password" required placeholder="Passwort">
      <button class="knopf">Öffnen</button></form>
    <label class="wahl"><input type="checkbox" id="merken"> Auf diesem Gerät merken</label>
    ${fehlerText ? `<p class="hinweis" role="alert">${esc(fehlerText)}</p>` : ""}
    <p class="leise">Bitte die Inhalte nicht weitergeben. Fehler und Ideen über „Rückmeldung“ oder direkt an mich.</p>`;
  document.getElementById("pw").focus();
  document.getElementById("anmelden").addEventListener("submit", async (e) => {
    e.preventDefault();
    const knopf = e.target.querySelector("button");
    knopf.disabled = true; knopf.textContent = "Prüfe …";
    const basis = await crypto.subtle.importKey("raw", new TextEncoder().encode(document.getElementById("pw").value), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64bytes(TEST.salt), iterations: TEST.iterationen }, basis, 256);
    TEST_KEY = await crypto.subtle.importKey("raw", bits, "AES-GCM", false, ["decrypt"]);
    if (!(await keyPasst())) { TEST_KEY = null; anmeldung("Das Passwort stimmt nicht."); return; }
    const roh = btoa(String.fromCharCode(...new Uint8Array(bits)));
    (document.getElementById("merken").checked ? localStorage : sessionStorage).setItem(KEY_SPEICHER, roh);
    route();
  });
}

const KATEGORIE_TEXT = {
  "GEDECKT": "gedeckt", "VERKÜRZT": "verkürzt", "ZUGESPITZT": "zugespitzt", "NICHT GEDECKT": "nicht gedeckt",
  "NICHT PRÜFBAR": "nicht prüfbar", "QUELLE NICHT AUFFINDBAR": "Quelle nicht auffindbar",
};
const KATEGORIE_ERKL = {
  "GEDECKT": "Die genannte Quelle stützt die Aussage.",
  "VERKÜRZT": "Im Kern richtig, lässt aber Wichtiges weg.",
  "ZUGESPITZT": "Die Quelle gibt die Richtung her, die Aussage übertreibt.",
  "NICHT GEDECKT": "Die Quelle widerspricht der Aussage.",
  "NICHT PRÜFBAR": "Mit den verfügbaren Quellen nicht zu entscheiden.",
  "QUELLE NICHT AUFFINDBAR": "Die Quelle, auf die sich die Aussage beruft, war nicht zu finden.",
};
const STATUS_REIHE = ["eingehalten", "umgesetzt", "teilweise umgesetzt", "in Arbeit", "nicht begonnen"];
const STATUS_BALKEN = { "eingehalten": "b-gut", "umgesetzt": "b-gut", "teilweise umgesetzt": "b-mittel", "in Arbeit": "b-mittel", "nicht begonnen": "b-neutral" };
const STIMME_TEXT = { ja: "Ja", nein: "Nein", enthaltung: "Enthaltung", ungueltig: "ungültig", nicht_abgegeben: "nicht abgegeben" };

const kat = (k) => k ? `<span class="badge k-${slug(k)}" title="${esc(KATEGORIE_ERKL[k] || "")}">${esc(KATEGORIE_TEXT[k] || k)}</span>` : "";
const status = (s) => s ? `<span class="badge s-${slug(s)}">${esc(s)}</span>` : "";
const stimme = (s) => `<span class="badge st-${slug(s)}">${esc(STIMME_TEXT[s] || s)}</span>`;
const kiBadge = `<span class="badge ki" title="Automatisch mit KI erstellt und durch feste Regeln geprüft">KI-Einordnung</span>`;

// T(text): Bedienwort in der gewählten Sprache (feste Übersetzungen), sonst unverändert
const T = (x) => (typeof UI !== "undefined" && UI && uiText(String(x))) || x;
function balken(teile) { // teile: [[anzahl, klasse, text]]
  teile = teile.map(([n, k, t]) => [n, k, T(t)]);
  const sum = teile.reduce((a, t) => a + t[0], 0) || 1;
  return `<div class="balken" role="img" aria-label="${esc(teile.map((t) => `${t[2]}: ${t[0]}`).join(", "))}">${
    teile.filter((t) => t[0]).map((t) => `<span class="${t[1]}" style="width:${(100 * t[0]) / sum}%"></span>`).join("")}</div>
    <div class="legende">${teile.map((t) => `<span><i class="${t[1]}"></i>${esc(t[2])} <bdi>${zahl(t[0])}</bdi></span>`).join("")}</div>`;
}

const abo = (pfad, was) => TEST ? "" : `<p class="leise"><a href="feeds/${pfad}.xml" type="application/rss+xml">${esc(was)} · <span>abonnieren (RSS)</span></a> · ohne Konto, in jeder Feed-App</p>`;

function teilen(titel, pfad) {
  return `<div class="teilen"><button class="knopf-klein" type="button" data-teilen="${esc(pfad)}" data-titel="${esc(titel)}">Teilen</button>
    <p class="melden"><a href="#/feedback?art=inhalt">Inhaltlichen Fehler auf dieser Seite melden</a></p></div>`;
}

function seite(html, titel) {
  const m = $main();
  m.innerHTML = html + `<p class="fuss leise"><a href="#/methodik">Methodik</a> · <a href="#/impressum">Impressum</a> · <a href="#/datenschutz">Datenschutz</a></p>`;
  if (UI) uiAnwenden(m);  // sofort, damit auch automatisch übersetzte Daten den Hinweis auslösen
  if (m.querySelector(".ueb, .ueb-auto")) m.insertAdjacentHTML("afterbegin", uebHinweis());  // nur wo wirklich übersetzt wurde
  betraegeMarkieren(m);
  document.title = titel ? `${titel} – Faktenlage` : "Faktenlage";
  m.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  stopVorlesen();
}

function fehler(e) {
  seite(`<h1>Nicht verfügbar</h1><p class="leer">${esc(e.message || e)}. Vielleicht ist der Datenstand noch nicht da oder du bist offline.</p><p><a href="#/">Zur Startseite</a></p>`);
}

// ---------- Ansichten ----------
// ---------- Zeitung: Titelseite, Ressorts, Lokalteil, Woche ----------
// ---------- Sprache: Inhalte in Einfacher Sprache oder Übersetzung (KI), Bedienung bleibt deutsch ----------
// Wörterbuch deutscher Text → Fassung (daten/uebersetzungen/<sprache>.json). Zitate stehen nie darin.
const SPRACH_KEY = "faktenlage.sprache";
let SPRACHE = (() => { try { return localStorage.getItem(SPRACH_KEY) || "de"; } catch { return "de"; } })();
let UEB = null;
const UEB_HINWEIS = {
  einfach: "Diese Texte sind in Einfacher Sprache. Eine KI hat sie geschrieben. Zitate stehen im Original. Das Menü ist noch in normaler Sprache.",
  en: "Texts on this page were translated by AI. Quotes remain in the original German. Some details are still in German.",
  tr: "Bu sayfadaki metinler yapay zekâ tarafından çevrildi. Alıntılar Almanca aslında kaldı. Bazı ayrıntılar henüz Almanca.",
  ru: "Тексты на этой странице переведены с помощью ИИ. Цитаты приведены в оригинале на немецком. Некоторые детали пока на немецком.",
  ar: "تمت ترجمة النصوص في هذه الصفحة بواسطة الذكاء الاصطناعي. الاقتباسات باللغة الألمانية الأصلية. بعض التفاصيل ما زالت بالألمانية.",
  pl: "Teksty na tej stronie przetłumaczyła sztuczna inteligencja. Cytaty pozostają w oryginale po niemiecku. Niektóre szczegóły są jeszcze po niemiecku.",
  uk: "Тексти на цій сторінці перекладено за допомогою ШІ. Цитати наведено в оригіналі німецькою. Деякі деталі поки німецькою.",
};
async function uebLaden() {
  // Fehlschlag nicht merken (null): beim nächsten Seitenaufruf neu versuchen
  UEB = SPRACHE === "de" ? {} : await lade(`uebersetzungen/${SPRACHE}.json`).catch(() => null);
  await uiLaden();
}

// ---------- Bedienung: feste, von Hand gepflegte Übersetzungen (web/i18n.json, tools/ui_texte.py) ----------
// Ersetzt nur Texte, die genau einem Eintrag entsprechen (Menü, Überschriften, Knöpfe, Suchfelder); Inhalte bleiben unberührt.
let UI_ALLE = null, UI = null;
const UI_ATTR = ["placeholder", "aria-label", "title"];
async function uiLaden() {
  if (SPRACHE === "de" || SPRACHE === "einfach") { UI = null; uiAnwenden(document.body); return; }
  if (!UI_ALLE) UI_ALLE = await fetch("i18n.json").then((r) => r.json()).catch(() => ({}));
  UI = {};
  UI_MUSTER = [];
  for (const [de, v] of Object.entries(UI_ALLE)) {
    if (!v[SPRACHE]) continue;
    if (/\{[a-z]\}/.test(de)) {  // Platzhalter {n}, {m}, {a}, {b} stehen für Zahlen, {x}, {y} für beliebigen Text (Daten, Namen)
      const re = de.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{([a-z])\}/g, (_, k) => ("xyz".includes(k)
        ? `(?<${k}>.+?)` : `(?<${k}>\\d(?:[\\d.,\\s]*\\d)?)`));  // Zahlen auch „2 958“ (ru, uk, pl)
      UI_MUSTER.push([new RegExp(`^${re}$`), v[SPRACHE]]);
    } else UI[de] = v[SPRACHE];
  }
  uiAnwenden(document.body);
}
let UI_MUSTER = [];
// Ein Textstück: genauer Eintrag, Muster mit Zahl, reine Zahl, „Vorsilbe: Rest“ oder Teile mit „ · “ – sonst null.
function uiText(t) {
  if (UI[t]) return UI[t];
  if (/^\d[\d.,\s]*$/.test(t)) return t;
  for (const [re, ziel] of UI_MUSTER) {
    const m = t.match(re);
    if (m) {
      let z = ziel;
      if (typeof z === "object") {  // Pluralformen (ru, uk, pl)
        const k = new Intl.PluralRules(SPRACHE).select(Number((m.groups.n || "").replace(/[.,\s]/g, "")));
        z = z[k] || z.many || z.other || Object.values(z)[0];
      }
      // Text-Platzhalter selbst übersetzen, wenn möglich (z. B. Beratungsstand nach „Bundestag 2026:“)
      return z.replace(/\{([a-z])\}/g, (_, k) => ("xyz".includes(k) ? (uiText(m.groups[k] ?? "") ?? m.groups[k]) : m.groups[k]) ?? "");
    }
  }
  if (t.startsWith("· ")) {  // Brotkrumen „Themen · Rente“
    const r = uiText(t.slice(2));
    return r === null ? null : `· ${r}`;
  }
  if (t.includes(" · ")) {
    const de = t.split(" · "), teile = de.map(uiText);  // Teile ohne Eintrag (Namen, Daten) bleiben stehen
    return teile.some((x) => x !== null) ? teile.map((x, i) => x ?? de[i]).join(" · ") : null;
  }
  const i = t.indexOf(": ");
  if (i > 0 && UI[t.slice(0, i + 1)]) {
    const rest = uiText(t.slice(i + 2));
    if (rest !== null) return `${UI[t.slice(0, i + 1)]} ${rest}`;
  }
  return null;
}
function uiAnwenden(root) {
  if (!root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest(".ueb, script, style, textarea") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const de = n.__de ?? n.nodeValue.replace(/\s+/g, " ").trim();
    let neu = UI && de && !/^[\d.,]+$/.test(de) ? uiText(de) : null;
    // Daten mit KI-Übersetzung (Gesetzes- und Abstimmungstitel …), die ohne tx() ausgegeben werden: gekennzeichnet
    const ki = !neu && UI && UEB && de && de.length > 3 ? UEB[de] : null;
    if (ki) neu = ki;
    if (neu) {
      if (n.__de === undefined) n.__de = de;
      const [, vor, , nach] = n.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/);
      n.nodeValue = vor + neu + nach;
      n.parentElement.lang = SPRACHE;
      if (ki) {
        const el = n.parentElement;
        el.classList.add("ueb-auto");
        if (!el.title) el.title = `KI-Übersetzung · Original: ${de}`;
        if (SPRACHE === "ar" && el.childNodes.length === 1) el.dir = "rtl";
      }
    } else if (n.__de !== undefined && !UI) {
      const [, vor, , nach] = n.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/);
      n.nodeValue = vor + n.__de + nach;
      n.parentElement.removeAttribute("lang");
    }
  }
  const els = root.querySelectorAll ? [root, ...root.querySelectorAll("[placeholder],[aria-label],[title]")] : [];
  for (const el of els) {
    for (const a of UI_ATTR) {
      if (!el.hasAttribute?.(a)) continue;
      const k = `de${a.replace("-", "")}`;
      const de = el.dataset[k] ?? el.getAttribute(a);
      if (UI && UI[de]) { el.dataset[k] = de; el.setAttribute(a, UI[de]); }
      else if (!UI && el.dataset[k] !== undefined) el.setAttribute(a, el.dataset[k]);
    }
  }
}
new MutationObserver((ms) => {
  if (!UI) return;
  for (const m of ms) for (const n of m.addedNodes) uiAnwenden(n.nodeType === 1 ? n : n.parentElement);
}).observe(document.body, { childList: true, subtree: true });
// tx(text, kuerzen, glossar): übersetzte Fassung (gekennzeichnet) oder der deutsche Text, beides HTML-sicher.
// glossar=true nur außerhalb von Links (kein Knopf im Link).
function tx(t, f = (x) => x, glossar = false) {
  const gl = (h) => (glossar ? glossiert(h) : h);
  const u = t && UEB && UEB[String(t).trim()];
  if (!u) return gl(esc(f(t)));
  const lang = SPRACHE === "einfach" ? "de" : SPRACHE;
  return `<span class="ueb" lang="${lang}"${SPRACHE === "ar" ? ' dir="rtl"' : ""} title="${esc(SPRACHE === "einfach" ? "Einfache Sprache (KI)" : "KI-Übersetzung")} · Original: ${esc(t)}">${gl(esc(f(u)))}</span>`;
}
const uebHinweis = () => (SPRACHE !== "de" && UEB_HINWEIS[SPRACHE]
  ? `<p class="hinweis ueb-hinweis" lang="${SPRACHE === "einfach" ? "de" : SPRACHE}"${SPRACHE === "ar" ? ' dir="rtl"' : ""}>${esc(UEB_HINWEIS[SPRACHE])}</p>` : "");

// ---------- Glossar: feste, von Hand geschriebene Erklärungen (daten/glossar.json), nur Deutsch/Einfache Sprache ----------
let GLOSSAR = null, GLOSSAR_RE = null, GLOSSAR_FORM = {};
async function glossarLaden() {
  GLOSSAR = await lade("glossar.json").catch(() => ({}));
  const formen = [];
  for (const [b, e] of Object.entries(GLOSSAR)) {
    for (const f of [b, ...(e.formen || [])]) {
      GLOSSAR_FORM[f] = b;
      const esc_ = f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
      formen.push([f.length, e.nur_vor_jahr ? `${esc_}(?=\\s\\d{4})` : esc_]);
    }
  }
  formen.sort((a, b) => b[0] - a[0]);
  GLOSSAR_RE = formen.length ? new RegExp(`(?<![\\p{L}\\p{N}])(${formen.map((x) => x[1]).join("|")})(?![\\p{L}\\p{N}])`, "gu") : null;
}
// Erstes Vorkommen jedes Begriffs in bereits HTML-sicherem Text antippbar machen
function glossiert(html, schonDa = new Set()) {
  if (!GLOSSAR_RE || !["de", "einfach"].includes(SPRACHE)) return html;
  return html.replace(GLOSSAR_RE, (m) => {
    const b = GLOSSAR_FORM[m.replace(/\s+/g, " ")];
    if (!b || schonDa.has(b)) return m;
    schonDa.add(b);
    return `<button type="button" class="begriff" data-begriff="${esc(b)}" aria-expanded="false">${m}</button>`;
  });
}
document.addEventListener("click", (e) => {
  const o = e.target.closest(".original-knopf");
  if (o) {
    const box = document.getElementById("original-titel");
    const auf = o.getAttribute("aria-expanded") !== "true";
    o.setAttribute("aria-expanded", String(auf));
    if (box) box.hidden = !auf;
    return;
  }
  const k = e.target.closest(".begriff");
  if (!k) return;
  const offen = k.nextElementSibling?.classList.contains("begriff-text");
  document.querySelectorAll(".begriff-text").forEach((x) => x.remove());
  document.querySelectorAll(".begriff[aria-expanded=true]").forEach((x) => x.setAttribute("aria-expanded", "false"));
  if (offen) return;
  const g = GLOSSAR?.[k.dataset.begriff];
  if (!g) return;
  k.setAttribute("aria-expanded", "true");
  k.insertAdjacentHTML("afterend", `<span class="begriff-text" role="note"><b>${esc(k.dataset.begriff)}:</b> ${esc(g.text)}</span>`);
});

// Gespeicherter Ort (nur auf diesem Gerät, localStorage) – für den Lokalteil; nie an einen Server geschickt.
const ORT_KEY = "faktenlage.ort";
const ortHolen = () => { try { return JSON.parse(localStorage.getItem(ORT_KEY) || "null"); } catch { return null; } };
const ortMerken = (o) => { try { localStorage.setItem(ORT_KEY, JSON.stringify(o)); } catch { /* privater Modus */ } };

function ressortLeiste(h, aktiv) {
  const r = h.ressorts || {};
  const eintraege = [["", "Titelseite"], ...Object.entries(r).filter(([k]) => k !== "lokal").map(([k, t]) => [`ressort/${k}`, t]),
    ["lokal", "Lokal"], ["woche", "Woche"]];
  return `<nav class="ressorts" aria-label="Ressorts">${eintraege.map(([pfad, t]) =>
    `<a href="#/${pfad}" ${pfad === aktiv ? 'aria-current="page"' : ""}>${esc(t)}</a>`).join("")}</nav>`;
}

// Abdeckung: wie viele der beobachteten Medien berichten (Punkte, ohne Einordnung der Medien)
function abdeckung(n, gesamt) {
  gesamt = Math.max(gesamt || 0, n);
  return `<span class="abdeckung" title="${esc(n)} von ${esc(gesamt)} Medien berichten"><span class="punkte" aria-hidden="true">${
    Array.from({ length: gesamt }, (_, k) => `<i${k < n ? ' class="an"' : ""}></i>`).join("")}</span><span>${zahl(n)} Medien</span></span>`;
}

// Kleine Symbole (Strich, currentColor); Text immer zusätzlich für Screenreader
const ICON = {
  bundestag: '<path d="M3 10h18M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18M12 3l9 5H3z"/>',
  stimmen: '<path d="M4 5h16v11H9l-5 4z"/>',
  verlauf: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  zusage: '<path d="M6 3h9l3 3v15H6z"/><path d="M9 13l2 2 4-4"/>',
  abstimmung: '<rect x="4" y="9" width="16" height="11" rx="2"/><path d="M9 9V4h6v5"/>',
  nachrichten: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h10M7 13h6"/>',
  gesetz: '<path d="M7 3h10v18H7z"/><path d="M10 8h4M10 12h4M10 16h2"/>',
};
const icon = (n) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const ichip = (n, zahlWert, text) => `<span class="ichip" title="${esc(`${zahlWert} ${text}`)}">${icon(n)}${zahl(zahlWert)}<span class="sr"> ${esc(T(text))}</span></span>`;
function infoChips(t) {
  const w = (t.warum || []).join(" | "), c = [];
  const m = (re) => +(w.match(re)?.[1] || 0);
  if ((t.geschichten || []).length > 1) c.push(ichip("verlauf", t.geschichten.length, "Geschichten zum Ereignis"));
  if (m(/(\d+) Vorg/)) c.push(ichip("bundestag", m(/(\d+) Vorg/), "Vorgänge im Bundestag"));
  if (m(/(\d+) Abstimmung/)) c.push(ichip("abstimmung", m(/(\d+) Abstimmung/), "Abstimmungen"));
  if (m(/(\d+) Aussage/)) c.push(ichip("stimmen", m(/(\d+) Aussage/), "Aussagen aus der Politik"));
  if (m(/(\d+) Koalitionszusage/)) c.push(ichip("zusage", m(/(\d+) Koalitionszusage/), "Zusagen"));
  return c.length ? `<div class="karten-fuss">${c.join("")}</div>` : "";
}

function punktKarte(t, i, extra = "", gesamt = 0) {
  const auf = i === 0;
  return `<a class="karte${auf ? " aufmacher" : ""}" href="#/geschichte/${t.id}">
    <div class="meta">${extra ? `<span class="etikett">${extra}</span>` : ""}${abdeckung((t.medien || []).length, gesamt)}</div>
    <h2 class="karten-titel">${tx(t.titel)}</h2>
    ${t.zusammenfassung ? `<p class="zf">${tx(t.zusammenfassung)}</p>` : ""}
    ${infoChips(t)}</a>`;
}
// Kompakte Zeile für weitere wichtige Themen (ohne Zusammenfassung)
function punktZeile(t, extra = "", gesamt = 0) {
  return `<a class="zeile punkt-zeile" href="#/geschichte/${t.id}"><span>
    <span class="meta">${extra ? `<span class="etikett klein">${extra}</span>` : ""}${abdeckung((t.medien || []).length, gesamt)}</span>
    <b>${tx(t.titel)}</b>${infoChips(t)}</span></a>`;
}
const medienGesamt = (h) => new Set(Object.values((h.regeln || {}).gruppen || {}).flat()).size;
const anzahlText = (n) => n === 1 ? "1 wichtiges Thema" : `${n} wichtige Themen`;

// Stand der Nachrichten (letzter Abruf); deutlicher Hinweis, wenn er über 12 Stunden zurückliegt
function nachrichtenStand(h, meta) {
  const n = h.nachrichtenstand ? new Date(h.nachrichtenstand) : null;
  const zeit = n ? n.toLocaleString(LOC(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  if (n && Date.now() - n.getTime() > 12 * 3600e3) {
    return `<p class="stand alt"><span>Nachrichtenstand ${esc(zeit)} Uhr. Seitdem wurden keine neuen Meldungen abgerufen.</span></p>`;
  }
  return `<p class="stand"><span>Stand ${n ? esc(zeit) + " Uhr" : datum(h.stand || meta.stand)}</span></p>`;
}

async function heute() {
  const [meta, h, ges, ti] = await Promise.all([lade("meta.json"), lade("heute.json"), lade("nachrichten.json"), lade("themen/index.json").catch(() => [])]);
  const tn = {}; for (const o of ti) { tn[o.schluessel] = o.name; for (const u of o.themen || []) tn[u.schluessel] = u.name; }
  const etikett = (t) => esc(t.thema ? T(tn[t.thema] || "") : (h.ressorts || {})[t.ressort] || "");
  const top = h.punkte || [];
  const gesamt = medienGesamt(h);
  const drin = new Set(top.flatMap((t) => t.geschichten));
  const rest = ges.filter((g) => !drin.has(g.id)).slice(0, 15);
  const neu = (await lade("aussagen/geprueft.json").catch(() => [])).slice(0, 6);
  const neuKarte = (a) => { const b = a.belegpruefung || {};
    return `<a class="wisch-karte" href="#/aussage/${a.id}"><span class="stimme-kopf">${avatar(a.person || a.partei, a.partei)}<b>${esc(a.person || "")}</b></span>
      <q>${esc(kurz(a.wortlaut, 110))}</q>${kat(b.kategorie)}</a>`; };
  seite(`
    ${ressortLeiste(h, "")}
    ${nachrichtenStand(h, meta)}
    ${await fuerDich()}
    <h1>Heute</h1><p class="leise unter-h1">${anzahlText(top.length)}</p>
    ${top.slice(0, 5).map((t, i) => punktKarte(t, i, etikett(t), gesamt)).join("") || `<p class="leer">Noch keine Nachrichten ausgewertet.</p>`}
    ${top.length > 5 ? `<h2>Außerdem wichtig</h2><div class="liste">${top.slice(5).map((t) => punktZeile(t, etikett(t), gesamt)).join("")}</div>` : ""}
    ${neu.length ? `<h2>Neu geprüft</h2><div class="wisch">${neu.map(neuKarte).join("")}</div>
      <p class="leise"><a href="#/faktencheck">Alle Faktenchecks</a></p>` : ""}
    ${rest.length ? `<h2>Weitere Meldungen</h2>${mehr(rest, 6, (g) => `
      <a class="zeile" href="#/geschichte/${g.id}"><span>${tx(g.titel)}<br>${abdeckung(g.medien, gesamt)}</span></a>`)}` : ""}
    <p class="leise" style="margin-top:28px">${kiBadge} Zusammenfassungen sind automatisch erstellt; die Auswahl folgt festen Regeln ohne KI.
      <a href="#/methodik#auswahl">Wie die Themen ausgewählt werden</a></p>
    ${abo("heute", "Die Titelseite")}`, "Heute");
}
async function ressort(key) {
  const [h, r] = await Promise.all([lade("heute.json"), lade(`ressorts/${key}.json`)]);
  const p = r.punkte || [];
  seite(`
    ${ressortLeiste(h, `ressort/${key}`)}
    <p class="leise">Stand ${datum(r.stand)}</p>
    <h1>${esc(r.titel)}</h1>
    ${p.map((t, i) => punktKarte(t, i, "", medienGesamt(h))).join("") || `<p class="leer">Heute nichts, was die Schwelle erreicht.</p>`}
    <p class="leise"><a href="#/methodik#auswahl">Wie die Themen ausgewählt werden</a></p>`, r.titel);
}

async function lokalteil() {
  const h = await lade("heute.json");
  const ort = ortHolen();
  const formular = `<form class="suche" role="search" aria-label="Ort für den Lokalteil" id="lokalsuche">
      <input id="lokalort" placeholder="Ort oder Postleitzahl" aria-label="Ort oder Postleitzahl" value="${esc(ort?.name || "")}" inputmode="search">
      <button class="knopf">${ort ? "Ändern" : "Übernehmen"}</button></form>
    <p class="leise">Der Ort wird nur auf diesem Gerät gespeichert, auch für „Meine Abgeordneten“.</p>`;
  let inhalt = `<p class="leer">Bitte Ort oder Postleitzahl eingeben.</p>`;
  if (ort?.land) {
    const l = await lade(`lokal/${slug(ort.land)}.json`).catch(() => null);
    const p = (l?.punkte || []).slice();
    const namen = [ort.name, ort.gemeinde, ort.kreis].filter(Boolean).map((x) => x.toLowerCase().replace(/,.*$/, "").trim()).filter((x) => x.length > 2);
    const nah = (t) => namen.some((n) => `${t.titel} ${t.zusammenfassung || ""}`.toLowerCase().includes(n));
    p.sort((a, b) => nah(b) - nah(a));  // Meldungen, die den Ort oder Kreis nennen, zuerst
    inhalt = `<p class="leise">${esc(ort.land)} · Regionalmeldungen der Landesrundfunkanstalt über tagesschau.de${l ? ` · Stand ${datum(l.stand)}` : ""}</p>
      ${p.map((t, i) => punktKarte(t, i, nah(t) ? "In deiner Nähe" : "")).join("") || `<p class="leer">Gerade keine Regionalmeldungen.</p>`}`;
  }
  seite(`${ressortLeiste(h, "lokal")}<h1>Lokal${ort?.name ? `: ${esc(ort.name)}` : ""}</h1>${formular}<div id="lokalinhalt">${inhalt}</div>`, "Lokal");
  document.getElementById("lokalsuche").addEventListener("submit", async (e) => {
    e.preventDefault();
    const o = await ortFinden(document.getElementById("lokalort").value.trim());
    if (!o) { document.getElementById("lokalinhalt").innerHTML = `<p class="leer">Ort nicht gefunden.</p>`; return; }
    ortMerken(o); lokalteil();
  });
}

// Ort/PLZ → {name, gemeinde, kreis, land, wahlkreis_nr} (gleiche Daten wie „Meine Abgeordneten“)
async function ortFinden(q) {
  if (!q) return null;
  if (/^\d{5}$/.test(q)) {
    const karte = await lade("wahlkreise/plz.json").catch(() => ({}));
    const t = karte[q];
    if (t && t.length) {
      const w = await lade(`wahlkreise/${t[0][0]}.json`);
      return { name: `${q} ${t[0][2] || ""}`.trim(), gemeinde: (t[0][2] || "").split(" ")[0], land: w.land, wahlkreis_nr: w.wahlkreis_nr };
    }
  }
  const orte = await lade("wahlkreise/orte.json");
  const s = q.toLowerCase();
  const o = orte.find((x) => x.plz === q) || orte.find((x) => x.gemeinde.toLowerCase() === s)
    || orte.find((x) => x.gemeinde.toLowerCase().startsWith(s)) || orte.find((x) => (x.teil || "").toLowerCase().startsWith(s));
  return o ? { name: (o.teil && !/^\d/.test(o.teil) ? o.teil : o.gemeinde.replace(/, .*$/, "")), gemeinde: o.gemeinde, kreis: o.kreis, land: o.land, wahlkreis_nr: o.wahlkreis_nr } : null;
}

async function woche(kw) {
  const [h, w, archiv] = await Promise.all([lade("heute.json"), lade(kw ? `wochen/${kw}.json` : "woche.json"),
    lade("wochen.json").catch(() => [])]);
  const p = w.punkte || [];
  seite(`
    ${ressortLeiste(h, "woche")}
    <p class="leise">${datum(w.von)} – ${datum(w.bis)}${w.abgeschlossen ? "" : " · laufende Woche, wird täglich ergänzt"}</p>
    <h1>Die Woche: ${anzahlText(p.length)}</h1>
    ${p.map((t, i) => punktKarte(t, i, "", medienGesamt(h))).join("") || `<p class="leer">Noch nichts.</p>`}
    ${archiv.length > 1 ? `<h2>Frühere Wochen</h2><div class="liste">${archiv.filter((a) => a.woche !== w.woche).map((a) => `
      <a class="zeile" href="#/woche/${esc(a.woche)}"><span>${datum(a.von)} – ${datum(a.bis)}<br><span class="quelle">${esc(a.titel.join(" · "))}</span></span><span class="wert">${esc(a.woche)}</span></a>`).join("")}</div>` : ""}
    <p class="leise"><a href="#/methodik#auswahl">Wie die Themen ausgewählt werden</a></p>`, "Die Woche");
}

function originalTitel(g) {
  // Privat: Schlagzeilen der Medien; öffentlich nur Medium und Link (keine fremden Texte).
  const ms = (g.meldungen || []).slice(0, 12);
  return `<div id="original-titel" class="original-titel" hidden>
    <p class="leise">Der Titel oben ist neutral formuliert (KI). Original bei den Medien:</p>
    <ul>${ms.map((m) => `<li><a href="${esc(m.url)}" rel="noopener">${esc(m.medium)}</a>${m.schlagzeile ? `: „${esc(m.schlagzeile)}“` : ""} <span class="quelle">${datum(m.zeit)}</span></li>`).join("")}</ul></div>`;
}

// Parteifarbe nur als kleiner Punkt am Namen (Wiedererkennung), keine Wertung
const PARTEI_FARBE = { CDU: "#2b2b2b", CSU: "#1f6fb5", SPD: "#d71f1d", "Grüne": "#3a9a3a", "BÜNDNIS 90/DIE GRÜNEN": "#3a9a3a",
  AfD: "#1fa0d8", "Die Linke": "#b0186b", FDP: "#e5c400", BSW: "#7d254f" };
const initialen = (n) => (n || "?").split(/\s+/).filter((w) => /^\p{Lu}/u.test(w)).slice(0, 2).map((w) => w[0]).join("") || "?";
function avatar(name, partei) {
  const f = PARTEI_FARBE[partei] || "var(--neutral)";
  return `<span class="avatar" aria-hidden="true" style="--pf:${f}">${esc(initialen(name))}</span>`;
}
const uhrzeit = (d) => (d ? new Date(d).toLocaleTimeString(LOC(), { hour: "2-digit", minute: "2-digit" }) : "");
const tagKurz = (d) => (d ? new Date(d).toLocaleDateString(LOC(), { day: "numeric", month: "short" }) : "");

// Stimmen: verknüpfte Aussagen + Äußerungen der Beteiligten zum Ereignis, je Aussage einmal, neueste zuerst
function stimmenSammeln(g) {
  const k = g.kontext || {}, u = g.uebersicht || {};
  const m = new Map();
  for (const a of k.aussagen || []) m.set(a.id, { id: a.id, name: a.person, partei: a.partei, datum: a.datum, wortlaut: a.wortlaut, person_id: a.person_id });
  for (const p of u.personen || []) for (const a of [...(p.jetzt || []), ...(p.frueher || [])])
    if (!m.has(a.id)) m.set(a.id, { id: a.id, name: p.name, partei: p.partei, datum: a.datum, wortlaut: a.wortlaut, person_id: p.person_id });
  const alle = [...m.values()].sort((x, y) => String(y.datum).localeCompare(String(x.datum)));
  // Abwechslung: zuerst je Person die neueste Aussage, dann die übrigen
  const gesehen = new Set(), erst = [], rest = [];
  for (const a of alle) { const key = a.person_id || a.name || a.partei; (gesehen.has(key) ? rest : erst).push(a); gesehen.add(key); }
  return [...erst, ...rest];
}
function stimmeKarte(a) {
  return `<a class="stimme" href="#/aussage/${a.id}">
    <span class="stimme-kopf">${avatar(a.name || a.partei, a.partei)}<span><b>${esc(a.name || a.partei || "")}</b>${a.partei && a.name ? `<span class="leise"> · ${esc(a.partei)}</span>` : ""}
      <br><span class="leise">${datum(a.datum)}</span></span></span>
    <q>${esc(kurz(a.wortlaut, 220))}</q></a>`;
}

// ---------- Positionen der Parteien (Diskussionsthemen): Abstimmung, Wahlprogramm, jüngste Aussage ----------
// Nur belegte Angaben nebeneinander; Reihenfolge alphabetisch, keine Bewertung.
const FRAKTIONEN = [["AfD", ["AfD"]], ["CDU/CSU", ["CDU/CSU", "CDU, CSU", "CDU", "CSU"]], ["Grüne", ["BÜ90/GR", "BÜNDNIS 90/DIE GRÜNEN", "Grüne", "GRÜNE"]],
  ["Die Linke", ["Die Linke", "DIE LINKE", "Linke"]], ["SPD", ["SPD"]]];
const fraktionVon = (name) => FRAKTIONEN.find(([, al]) => al.includes(name))?.[0] || null;
const FARBE_F = { AfD: PARTEI_FARBE.AfD, "CDU/CSU": PARTEI_FARBE.CDU, "Grüne": PARTEI_FARBE["Grüne"], "Die Linke": PARTEI_FARBE["Die Linke"], SPD: PARTEI_FARBE.SPD };
const POS_KLASSE = { "dafür": "gut", "dagegen": "schlecht", "bedingt": "mittel", "unklar": "neutral" };
const stamm = (w) => w.toLowerCase().replace(/[^a-zäöüß]/g, "").slice(0, 5);

async function positionen(g, stimmen) {
  const k = g.kontext || {};
  const abst = await lade("abstimmungen.json").catch(() => []);
  const ids = new Set((k.abstimmungen || []).map((a) => a.id));
  const dips = new Set((k.vorgaenge || []).map((v) => v.dip_id));
  // jüngste Schlussabstimmung zum Ereignis
  const vote = abst.filter((a) => ids.has(a.id) || (dips.has(a.dip_id) && !/Änderungsantrag|Entschließungsantrag/i.test(a.titel)))
    .sort((a, b) => String(b.datum).localeCompare(String(a.datum)))[0];
  // Wahlprogramm-Fragen des Themas, die zum Ereignis passen
  const th = g.thema ? await lade(`themen/${g.thema}.json`).catch(() => null) : null;
  const worte = new Set([...(g.suchbegriffe || []), ...String(g.titel || "").split(/\s+/)].map(stamm).filter((w) => w.length >= 5));
  let fragen = (th?.haltung || []).filter((h) => h.frage.split(/[\s-]+/).some((w) => worte.has(stamm(w))));
  if (!fragen.length && (th?.haltung || []).length <= 3) fragen = th?.haltung || [];
  fragen = fragen.slice(0, 2);
  const zeilen = FRAKTIONEN.map(([f]) => {
    const z = vote?.fraktionen ? Object.entries(vote.fraktionen).find(([n]) => fraktionVon(n) === f)?.[1] : null;
    let stimme = null;
    if (z) {
      const n = (z.ja || 0) + (z.nein || 0) + (z.enthaltung || 0);
      if (n) {
        const m = vote.mehrheit?.[Object.keys(vote.fraktionen).find((x) => fraktionVon(x) === f)] || "";
        stimme = { wort: m === "ja" ? "Ja" : m === "nein" ? "Nein" : m === "enthaltung" ? "Enthaltung" : "gespalten",
          klasse: m === "ja" ? "gut" : m === "nein" ? "schlecht" : "mittel", ja: Math.round(100 * (z.ja || 0) / n) };
      }
    }
    const prog = fragen.map((h) => {
      const e = Object.entries(h.parteien || {}).find(([n]) => fraktionVon(n) === f);
      return e ? { frage: h.frage, wert: e[1] } : null;
    }).filter(Boolean);
    const aussage = stimmen.find((a) => fraktionVon(a.partei) === f);
    return { f, stimme, prog, aussage };
  }).filter((r) => r.stimme || r.prog.length || r.aussage);
  if (zeilen.length < 2) return "";
  return `<h2>Positionen der Parteien</h2>
    <div class="positionen">${zeilen.map((r) => `
      <div class="position">
        <div class="position-kopf"><span class="partei-punkt" style="--pf:${FARBE_F[r.f]}" aria-hidden="true"></span><b>${esc(r.f)}</b></div>
        <div class="position-werte">
          ${r.stimme ? `<span class="pill p-${r.stimme.klasse}" title="${esc(`${r.stimme.ja} % Ja`)}"><span class="leise">${esc(T("Abstimmung"))}</span> ${esc(T(r.stimme.wort))}${r.stimme.wort === "gespalten" ? ` · ${r.stimme.ja} % Ja` : ""}</span>` : ""}
          ${r.prog.map((p) => `<span class="pill p-${POS_KLASSE[p.wert] || "neutral"}" title="${esc(p.frage)}"><span class="leise">${esc(fragen.length > 1 ? p.frage : T("Programm"))}</span> ${esc(T(p.wert))}</span>`).join("")}
        </div>
        ${r.aussage ? `<a class="position-zitat" href="#/aussage/${r.aussage.id}">„${esc(kurz(r.aussage.wortlaut, 120))}“ <span class="leise">${esc(r.aussage.name || "")}, ${tagKurz(r.aussage.datum)}</span></a>` : ""}
      </div>`).join("")}</div>
    <p class="quelle">${vote ? `${esc(T("Abstimmung"))}: ${esc(vote.titel)} (${datum(vote.datum)}), Mehrheit der Fraktion. ` : ""}${fragen.length ? `${esc(T("Programm"))}: ${esc(T("Wahlprogramme, Einordnung durch KI"))}. ` : ""}${esc(T("Zitat: jüngste erfasste Aussage zum Ereignis."))}</p>`;
}

async function geschichte(id) {
  const [g, h] = await Promise.all([lade(`nachrichten/${id}.json`), lade("heute.json").catch(() => ({}))]);
  const k = g.kontext || {}, u = g.uebersicht || {};
  const pruefbar = (g.fakten || []).filter((f) => f.pruefbar || f.faktencheck);
  const medien = [...new Set((g.meldungen || []).map((m) => m.medium))];
  const erste = (g.meldungen || []).map((m) => m.zeit).filter(Boolean).sort()[0];
  const themaName = g.thema ? ((await lade("themen/index.json").catch(() => [])).flatMap?.((o) => [o, ...(o.themen || [])]) || []).find((t) => t.schluessel === g.thema)?.name : null;
  // Bundestag: Gesetzgebung zuerst, je Vorgang einmal, mit Stufen
  const vg = [...new Map((k.vorgaenge || []).map((v) => [v.dip_id, v])).values()]
    .sort((a, b) => (b.vorgangstyp === "Gesetzgebung") - (a.vorgangstyp === "Gesetzgebung"));
  const gesetze = await Promise.all(vg.slice(0, 2).map((v) => lade(`gesetze/${v.dip_id}.json`).catch(() => null)));
  const stimmen = stimmenSammeln(g);
  const pos = await positionen(g, stimmen);
  const nurGenannt = (u.personen || []).filter((p) => !(p.jetzt || []).length && !(p.frueher || []).length);
  const verlauf = (u.verlauf || []);
  const meine = verlauf.find((x) => x.id === g.id);
  const neuer = meine ? verlauf.filter((x) => x.zeit > meine.zeit && x.id !== g.id).at(-1) : null;  // jüngste Entwicklung
  const vorgangKarte = (v, gz) => `<a class="karte kompakt" href="#/gesetz/${v.dip_id}">
      <div class="meta"><span class="etikett">${esc(v.vorgangstyp || "Vorgang")}</span></div>
      <h3 class="karten-titel">${esc(v.titel)}</h3>
      ${gz && v.vorgangstyp === "Gesetzgebung" ? gesetzStufen(gz) : `<p class="leise">${esc(v.beratungsstand || "")}</p>`}</a>`;
  seite(`
    <p class="leise"><a href="#/">← ${esc(T("Heute"))}</a></p>
    <div class="meta story-meta">${themaName ? `<a class="etikett" href="#/thema/${esc(g.thema)}">${esc(T(themaName))}</a>` : ""}${abdeckung(medien.length, medienGesamt(h))}</div>
    <h1>${tx(g.titel)}${g.titel_eigen ? ` <button class="knopf-klein original-knopf" type="button" aria-expanded="false" aria-controls="original-titel" title="Eigener, neutraler Titel (KI). Hier die Originale der Medien.">Original</button>` : ""}</h1>
    ${erste ? `<p class="leise">${datum(erste)}, ${uhrzeit(erste)}${verlauf.length > 1 ? ` · ${verlauf.length} Geschichten seit ${datum(u.beginn)}` : ""}</p>` : ""}
    ${g.titel_eigen ? originalTitel(g) : ""}
    ${neuer ? `<a class="neuer-stand" href="#/geschichte/${neuer.id}"><span class="leise">${esc("Neuerer Stand")} · ${tagKurz(neuer.zeit)}, ${uhrzeit(neuer.zeit)}</span><b>${tx(neuer.titel)}</b></a>` : ""}
    ${g.zusammenfassung ? `<div class="kasten-ki">${kiBadge}<p>${tx(g.zusammenfassung, undefined, true)}</p></div>` : ""}

    ${pruefbar.length ? `<h2>${esc(pruefbar.some((f) => f.faktencheck) ? "Geprüfte Angaben" : "Prüfbare Angaben")}</h2><div class="pruef-liste">${pruefbar.map((f) => `
      <div class="pruef${f.faktencheck ? ` k-${slug(f.faktencheck.kategorie)}` : ""}"><span class="pruef-zeichen" aria-hidden="true">${f.faktencheck ? (/GEDECKT$/.test(f.faktencheck.kategorie) && !/NICHT/.test(f.faktencheck.kategorie) ? "✓" : "!") : "?"}</span>
        <span>${esc(f.aussage)}${f.faktencheck ? `<br><span class="quelle">${tx(f.faktencheck.faktensatz || "", undefined, true)}</span>` : ""}</span>
        <span class="wert">${f.faktencheck ? kat(f.faktencheck.kategorie) : `<span class="leise">${esc("noch offen")}</span>`}</span></div>`).join("")}</div>` : ""}

    ${vg.length ? `<h2>Im Bundestag</h2>${vg.slice(0, 2).map((v, i) => vorgangKarte(v, gesetze[i])).join("")}
      ${vg.length > 2 ? `<details><summary>${esc(`Weitere Vorgänge (${vg.length - 2})`)}</summary><div class="liste">${vg.slice(2).map((v) => `
        <a class="zeile" href="#/gesetz/${v.dip_id}"><span>${esc(v.titel)}</span><span class="wert">${esc(v.beratungsstand || "")}</span></a>`).join("")}</div></details>` : ""}` : ""}
    ${(k.abstimmungen || []).length ? `<h2>Abstimmungen</h2>${k.abstimmungen.map(abstimmungKarte).join("")}` : ""}

    ${pos}
    ${stimmen.length ? `<h2>Stimmen aus der Politik</h2><div class="stimmen">${stimmen.slice(0, 4).map(stimmeKarte).join("")}</div>
      ${stimmen.length > 4 ? `<details><summary>${esc(`Weitere Stimmen (${stimmen.length - 4})`)}</summary><div class="stimmen">${stimmen.slice(4, 20).map(stimmeKarte).join("")}</div></details>` : ""}` : ""}
    ${nurGenannt.length ? `<p class="genannt"><span class="leise">${esc("In Meldungen genannt")}:</span> ${nurGenannt.map((p) => `<a class="chip" href="#/person/${p.person_id}">${avatar(p.name, p.partei)}${esc(p.name)}</a>`).join("")}</p>` : ""}

    ${(k.zusagen || []).length ? `<h2>Zusagen im Koalitionsvertrag</h2><div class="liste">${k.zusagen.map((z) => `
      <a class="zeile" href="#/zusage/${z.id}"><span>${tx(z.text)}</span><span class="wert">${status(z.status)}</span></a>`).join("")}</div>` : ""}

    ${verlauf.length > 1 ? `<h2>Verlauf</h2><ol class="zeitleiste">${verlauf.slice().reverse().slice(0, 6).map((x) => `
      <li${x.id === g.id ? ' class="hier" aria-current="true"' : ""}><span class="zl-zeit">${tagKurz(x.zeit)}<br>${uhrzeit(x.zeit)}</span>
        <a href="#/geschichte/${x.id}">${tx(x.titel)}</a><span class="leise">${zahl(x.medien)} Medien</span></li>`).join("")}</ol>
      ${verlauf.length > 6 ? `<details><summary>${esc(`Frühere (${verlauf.length - 6})`)}</summary><ol class="zeitleiste">${verlauf.slice().reverse().slice(6).map((x) => `
        <li><span class="zl-zeit">${tagKurz(x.zeit)}<br>${uhrzeit(x.zeit)}</span><a href="#/geschichte/${x.id}">${tx(x.titel)}</a><span class="leise">${zahl(x.medien)} Medien</span></li>`).join("")}</ol></details>` : ""}` : ""}

    ${(u.organisationen || []).length || (u.hinweise || []).length ? `<details class="mehr-kontext"><summary>${esc("Weitere Zusammenhänge")}</summary>${uebersichtZusatz(u)}</details>` : ""}

    <h2>Quellen</h2><div class="quellen-chips">${[...Map.groupBy ? Map.groupBy(g.meldungen || [], (m) => m.medium) : new Map((g.meldungen || []).map((m) => [m.medium, [m]]))].map(([medium, ms]) => `
      <a class="chip" href="${esc(ms[0].url)}" rel="noopener" target="_blank">${esc(medium)}${ms.length > 1 ? `<span class="leise">${esc(`${ms.length} Meldungen`)}</span>` : `<span class="leise">${tagKurz(ms[0].zeit)}</span>`}</a>`).join("")}</div>
    ${teilen(g.titel, `geschichte/${g.id}`)}`, g.titel);
}

const ART_TEXT = {
  spende_partei: "Spende an", funktion_person: "Funktion", taetigkeit_person: "Tätigkeit", beteiligung_person: "Beteiligung",
  zuwendung_person: "Zuwendung", lobby_vorhaben: "Lobbyarbeit zu", funktion: "Funktion", taetigkeit: "Tätigkeit",
  beteiligung: "Beteiligung", zuwendung: "Zuwendung", spende: "Spende",
};

function uebersichtZusatz(u) {
  const orgZeile = (o) => `<div class="zeile"><span><b>${esc(o.name)}</b><br><span class="quelle">${(o.bezuege || []).slice(0, 4).map((b) =>
      `${esc(ART_TEXT[b.art] || b.art)} ${esc(b.partei || b.person || "")}${b.betrag ? ` ${Math.round(b.betrag).toLocaleString(LOC())} €` : ""}${b.datum ? ` (${datum(b.datum)})` : ""}`).join(" · ")}</span></span></div>`;
  return `${(u.organisationen || []).length ? `<h3>Genannte Organisationen</h3>${mehr(u.organisationen, 4, orgZeile)}` : ""}
    ${(u.hinweise || []).length ? `<div class="hinweis"><p><b>Zur Einordnung</b></p>${u.hinweise.map((h) => `<p>${esc(h.text)}</p>`).join("")}<p class="quelle">${esc(u.hinweis_text || "")}</p></div>` : ""}`;
}

function uebersichtBlock(u) {
  if (!u || !(u.personen || []).length && !(u.organisationen || []).length && !(u.verlauf || []).length) return "";
  const v = u.verlauf || [];
  const personZeile = (p) => {
    const letzte = [...(p.jetzt || [])][0];
    const frueher = (p.frueher || [])[0];
    const fn = (p.funktionen || []).map((f) => `${esc(ART_TEXT[f.art] || f.art)}: ${esc(f.organisation)}`).join(" · ");
    return `<div class="zeile"><span><a href="#/person/${p.person_id}"><b>${esc(p.name)}</b></a>${p.partei ? ` (${esc(p.partei)})` : ""}
      <br><span class="quelle">${esc(p.status)}</span>
      ${letzte ? `<br><a href="#/aussage/${letzte.id}">„${esc(kurz(letzte.wortlaut, 160))}“</a> <span class="leise">${datum(letzte.datum)}</span>` : ""}
      ${(p.zitiert || []).length && !letzte ? `<br><span class="leise">zitiert in: ${p.zitiert.map((z) => `<a href="${esc(z.url)}" rel="noopener" target="_blank">${esc(z.medium)}</a>`).join(", ")}</span>` : ""}
      ${frueher ? `<br><span class="leise">Früher zum Thema (${datum(frueher.datum)}):</span> <a href="#/aussage/${frueher.id}">„${esc(kurz(frueher.wortlaut, 140))}“</a>` : ""}
      ${fn ? `<br><span class="leise">Passende Angaben: ${fn}</span>` : ""}</span></div>`;
  };
  const orgZeile = (o) => `<div class="zeile"><span><b>${esc(o.name)}</b><br><span class="quelle">${(o.bezuege || []).slice(0, 4).map((b) =>
      `${esc(ART_TEXT[b.art] || b.art)} ${esc(b.partei || b.person || "")}${b.betrag ? ` ${Math.round(b.betrag).toLocaleString(LOC())} €` : ""}${b.datum ? ` (${datum(b.datum)})` : ""}`).join(" · ")}</span></span></div>`;
  const reihenfolge = { "äußert sich jetzt": 0 };
  const personen = [...(u.personen || [])].sort((a, b) => (reihenfolge[a.status] ?? (a.frueher.length ? 1 : 2)) - (reihenfolge[b.status] ?? (b.frueher.length ? 1 : 2)));
  return `<h2>Überblick zum Ereignis</h2>
    ${v.length > 1 ? `<p class="leise">${v.length} Geschichten seit ${datum(u.beginn)}</p><details><summary>Verlauf</summary><div class="liste">${v.slice(-12).reverse().map((x) =>
      `<a class="zeile" href="#/geschichte/${x.id}"><span>${tx(x.titel)}</span><span class="wert">${datum(x.zeit)} · ${x.medien} Medien</span></a>`).join("")}</div></details>` : ""}
    ${personen.length ? `<h3>Beteiligte Politiker</h3>${mehr(personen, 6, personZeile)}` : ""}
    ${(u.organisationen || []).length ? `<h3>Genannte Organisationen</h3>${mehr(u.organisationen, 4, orgZeile)}` : ""}
    ${(u.hinweise || []).length ? `<div class="hinweis"><p><b>Zur Einordnung</b></p>${u.hinweise.map((h) => `<p>${esc(h.text)}</p>`).join("")}<p class="quelle">${esc(u.hinweis_text || "")}</p></div>` : ""}`;
}

function befundZeile(b) {
  const handlung = b.art === "fehlt_bei_abstimmung" ? (b.entschuldigt ? "nicht abgestimmt (entschuldigt)" : "nicht abgestimmt")
    : b.stimme ? `stimmte ${esc(b.stimme)}` : "";
  return `<div class="zeile"><span>${b.wortlaut ? `${b.aussage_id ? `<a href="#/aussage/${b.aussage_id}">` : ""}„${esc(kurz(b.wortlaut, 160))}“${b.aussage_id ? "</a>" : ""} <span class="leise">${datum(b.datum)}</span>` : ""}
    ${b.abstimmung ? `<br><span class="quelle">${esc(kurz(b.abstimmung, 120))}${b.abstimmung_datum ? ` (${datum(b.abstimmung_datum)})` : ""}${handlung ? `: ${handlung}` : ""}</span>` : ""}
    ${(b.weitere_abstimmungen || []).length ? `<br><span class="quelle">und ${b.weitere_abstimmungen.length} weitere Abstimmung${b.weitere_abstimmungen.length > 1 ? "en" : ""} dazu</span>` : ""}
    ${b.organisation ? `<br><span class="quelle">Angabe: ${esc(b.organisation)}</span>` : ""}
    ${b.begruendung ? `<details><summary>Einordnung</summary><p>${esc(b.begruendung)}</p></details>` : ""}</span>
    <span class="wert"><span class="badge">${esc(BEFUND_TEXT[b.art] || b.art)}</span></span></div>`;
}

function abstimmungKarte(a) {
  const z = a.zahlen || {};
  return `<div class="karte"><h3>${esc(a.titel)}</h3><p class="leise">${datum(a.datum)} · ${esc(a.ergebnis || "")}</p>
    ${balken([[z.ja, "b-gut", "Ja"], [z.nein, "b-schlecht", "Nein"], [z.enthaltung, "b-mittel", "Enthaltung"]])}</div>`;
}

async function abgeordnete() {
  const q = new URLSearchParams(location.hash.split("?")[1] || "").get("q") || "";
  seite(`
    <h1>Meine Abgeordneten</h1>
    <p class="leise">Wohnort eingeben – du siehst, wer deinen Wahlkreis im Bundestag vertritt, wie diese Personen abgestimmt haben und was sie gesagt haben.</p>
    <form class="suche" role="search" aria-label="Suche nach Ort" id="ortsuche"><label class="leise" for="ort" hidden>Ort oder Postleitzahl</label>
      <input id="ort" name="q" placeholder="Ort oder Postleitzahl" autocomplete="address-level2" value="${esc(q)}" inputmode="search">
      <button class="knopf">Suchen</button></form>
    <div id="treffer"></div>
    <h2>Oder nach Namen</h2>
    <form class="suche" role="search" aria-label="Suche nach Name" id="namensuche"><input id="name" placeholder="Name, z. B. Scheer" aria-label="Name"><button class="knopf">Suchen</button></form>
    <div id="namen"></div>`, "Meine Abgeordneten");
  document.getElementById("ortsuche").addEventListener("submit", (e) => {
    e.preventDefault();
    location.hash = "#/abgeordnete?q=" + encodeURIComponent(document.getElementById("ort").value.trim());
  });
  document.getElementById("namensuche").addEventListener("submit", async (e) => {
    e.preventDefault();
    const s = document.getElementById("name").value.trim().toLowerCase();
    const alle = await lade("personen.json");
    const t = alle.filter((p) => p.name.toLowerCase().includes(s)).slice(0, 30);
    document.getElementById("namen").innerHTML = t.length ? `<div class="liste">${t.map((p) => `
      <a class="zeile" href="#/person/${p.id}"><span>${esc(p.name)}</span><span class="wert">${esc(p.partei || "")}</span></a>`).join("")}</div>` : `<p class="leer">Niemand gefunden.</p>`;
  });
  if (q) ortSuche(q);
}

async function ortSuche(q) {
  const box = document.getElementById("treffer");
  ortFinden(q).then((o) => o && ortMerken(o)).catch(() => {});
  const plz = /^\d{5}$/.test(q);
  if (plz) {  // PLZ-Punkte (GeoNames) im Wahlkreis-Gebiet – funktioniert auch in Großstädten mit mehreren Wahlkreisen
    const karte = await lade("wahlkreise/plz.json").catch(() => ({}));
    const treffer = karte[q];
    if (treffer && treffer.length) {
      const karten = await Promise.all(treffer.map(async ([nr, anteil, ort]) => {
        const w = await lade(`wahlkreise/${nr}.json`);
        return `<div class="karte"><p class="leise">${esc(q)} ${esc(ort || "")}${treffer.length > 1 ? ` · ${Math.round(anteil * 100)} % der Ortsteile` : ""}</p>
          <h3>Wahlkreis ${w.wahlkreis_nr}: ${esc(w.wahlkreis)}</h3>${abgeordneteZeilen(w)}</div>`;
      }));
      box.innerHTML = (treffer.length > 1 ? `<p class="hinweis">Diese Postleitzahl liegt in ${treffer.length} Wahlkreisen. Am genauesten ist die Suche mit dem Ortsnamen oder Stadtteil.</p>` : "") + karten.join("")
        + `<p class="leise">Zuordnung über die Lage der Postleitzahl (GeoNames, CC BY 4.0). An Wahlkreisgrenzen kann sie abweichen.</p>`;
      return;
    }
  }
  const orte = await lade("wahlkreise/orte.json");
  const s = q.toLowerCase();
  const t = orte.filter((o) => plz ? o.plz === q : o.gemeinde.toLowerCase().startsWith(s) || (o.teil || "").toLowerCase().startsWith(s));
  const wk = [...new Map(t.map((o) => [o.wahlkreis_nr, o])).values()].slice(0, 8);
  if (!wk.length) {
    box.innerHTML = `<p class="leer">${plz ? "Zu dieser Postleitzahl ist nichts verzeichnet. Bitte den Ortsnamen eingeben." : "Kein Ort gefunden."}</p>`;
    return;
  }
  const karten = await Promise.all(wk.map(async (o) => {
    const w = await lade(`wahlkreise/${o.wahlkreis_nr}.json`);
    const orteDesWk = t.filter((x) => x.wahlkreis_nr === o.wahlkreis_nr).map((x) => x.teil ? `${x.gemeinde} (${x.teil})` : x.gemeinde);
    return `<div class="karte"><p class="leise">${esc([...new Set(orteDesWk)].slice(0, 3).join(", "))} · ${esc(o.land)}</p>
      <h3>Wahlkreis ${w.wahlkreis_nr}: ${esc(w.wahlkreis)}</h3>${abgeordneteZeilen(w)}</div>`;
  }));
  box.innerHTML = karten.join("");
}

function abgeordneteZeilen(w) {
  return (w.hinweis ? `<p class="leise">${esc(w.hinweis)}</p>` : "") + w.abgeordnete.map((a) => a.person_id ? `<a class="zeile" href="#/person/${a.person_id}"><span>${esc(a.name)}</span><span class="wert">${esc(a.fraktion || "")} · ${esc(a.art)}</span></a>`
    : `<div class="zeile"><span>${esc(a.name)}</span><span class="wert">${esc(a.fraktion || "")} · ${esc(a.art)}</span></div>`).join("");
}

async function person(id) {
  const [p, ti] = await Promise.all([lade(`personen/${id}.json`), lade("themen/index.json").catch(() => [])]);
  const tn = {}; for (const o of ti) { tn[o.schluessel] = o.name; for (const u of o.themen || []) tn[u.schluessel] = u.name; }
  const m = p.mandat;
  const aemter = (p.aemter || []).filter((a) => !a.bis);
  const abst = p.abstimmungen || [];
  const z = { ja: 0, nein: 0, enthaltung: 0 }; abst.forEach((a) => { if (a.stimme in z) z[a.stimme]++; });
  const aussagen = p.aussagen || [];
  const geprueft = aussagen.filter((a) => a.belegpruefung).length;
  const themen = (p.themen || []).filter((t) => tn[t.thema]).slice(0, 6);
  const maxT = Math.max(1, ...themen.map((t) => t.aussagen));
  const filler = /keine erfasste Äußerung/;
  const ereig = (p.ereignisse || []).slice().sort((a, b) => filler.test(a.status) - filler.test(b.status));
  const ereigIds = new Set(ereig.map((e) => e.geschichte));
  const weitereNachr = (p.nachrichten || []).filter((g) => !ereigIds.has(g.id));
  const stimmZeile = (a) => `<div class="zeile stimm-zeile"><span class="pill p-${a.stimme === "ja" ? "gut" : a.stimme === "nein" ? "schlecht" : "mittel"}">${esc(STIMME_TEXT[a.stimme] || a.stimme)}</span>
    <span>${a.dip_id ? `<a href="#/gesetz/${a.dip_id}">${esc(a.titel)}</a>` : esc(a.titel)}<br><span class="quelle">${datum(a.datum)} · ${esc(a.ergebnis || "")}</span></span></div>`;
  const zitat = (a) => `<a class="stimme" href="#/aussage/${a.id}"><q>${esc(kurz(a.wortlaut, 220))}</q>
    <span class="stimme-fuss"><span class="leise">${datum(a.datum)}${a.thema && tn[a.thema] ? ` · ${esc(T(tn[a.thema]))}` : ""}</span>${a.belegpruefung ? kat(a.belegpruefung.kategorie) : ""}</span></a>`;
  seite(`
    <div class="profil-kopf">${avatar(p.name, p.partei).replace('class="avatar"', 'class="avatar gross"')}
      <div><h1>${esc(p.name)}</h1>
        <p class="leise">${p.partei ? `<span class="partei-punkt inline" style="--pf:${PARTEI_FARBE[p.partei] || "var(--neutral)"}" aria-hidden="true"></span>${esc(p.partei)}` : ""}</p>
        ${m ? `<p class="leise">${esc(m.art)}${m.wahlkreis ? ` · <a href="#/wahlkreis/${m.wahlkreis_nr}">Wahlkreis ${m.wahlkreis_nr} ${esc(m.wahlkreis)}</a>` : ""}</p>` : ""}</div></div>
    <div class="titel-aktionen">${folgenKnopf("person", p.id, p.name)}<a class="folgen" href="#/vergleich?art=personen&a=${p.id}">Vergleichen</a>
      ${p.bundestag_url ? `<a class="folgen" href="${esc(p.bundestag_url)}" rel="noopener" target="_blank">Kontakt</a>` : ""}</div>
    ${aemter.length ? `<div class="chips umbruch">${aemter.map((a) => `<span class="chip statisch">${esc(a.rolle)}${a.organisation ? `<span class="leise"> · ${esc(a.organisation)}</span>` : ""}</span>`).join("")}</div>` : ""}

    <div class="kacheln">
      ${abst.length ? `<a class="kachel" href="#abst" data-sprung="abst"><span class="kachel-titel">Abstimmungen</span><span class="kachel-wert">${zahl(abst.length)}</span>
        ${balken([[z.ja, "b-gut", "Ja"], [z.nein, "b-schlecht", "Nein"], [z.enthaltung, "b-mittel", "Enthaltung"]]).replace('class="balken"', 'class="balken mini"')}</a>` : ""}
      ${aussagen.length ? `<a class="kachel" href="#auss" data-sprung="auss"><span class="kachel-titel">Aussagen</span><span class="kachel-wert">${zahl(aussagen.length)}</span>
        <span class="leise">${geprueft ? `${zahl(geprueft)} geprüft` : "erfasst aus Reden und Interviews"}</span></a>` : ""}
    </div>

    ${themen.length ? `<h2>Spricht am meisten über</h2><div class="themen-balken">${themen.map((t) => `
      <a href="#/thema/${t.thema}"><span>${esc(T(tn[t.thema]))}</span><span class="tb"><i style="width:${Math.round(100 * t.aussagen / maxT)}%"></i></span><span class="leise">${zahl(t.aussagen)}</span></a>`).join("")}</div>` : ""}

    ${ereig.length ? `<h2>Aktuell beteiligt</h2>${mehr(ereig, 3, (e) => `
      <a class="zeile" href="#/geschichte/${e.geschichte}"><span>${tx(e.titel)}${filler.test(e.status) ? "" : `<br><span class="quelle">${esc(e.status)}</span>`}</span><span class="wert">${tagKurz(e.zeit)}</span></a>`)}` : ""}

    ${abst.length ? `<h2 id="abst">Abstimmungen</h2>${mehr(abst.slice(0, 40), 5, stimmZeile)}
      <p class="quelle">Namentliche Abstimmungen im Bundestag, bestätigt durch das Plenarprotokoll.</p>` : ""}
    ${aussagen.length ? `<h2 id="auss">Aussagen</h2><div class="stimmen">${aussagen.slice(0, 3).map(zitat).join("")}</div>
      ${aussagen.length > 3 ? `<details><summary>${aussagen.length - 3} weitere anzeigen</summary><div class="stimmen">${aussagen.slice(3, 30).map(zitat).join("")}</div></details>` : ""}` : ""}

    ${(p.befunde || []).length ? `<h2>Hinschauen</h2><p class="leise">Aussagen und Handeln nebeneinander, mit Quelle. Wertfrei, ohne Aussage über Gründe.</p>
      ${mehr(p.befunde, 3, befundZeile)}` : ""}
    ${(p.drehtuer || []).length ? `<h2>Heute im Lobbyregister</h2><p class="leise">Angaben der Organisation im Lobbyregister des Bundestages.</p>${mehr(p.drehtuer, 3, drehtuerZeile)}` : ""}
    ${weitereNachr.length ? `<details><summary>${esc(`Weitere Nachrichten (${weitereNachr.length})`)}</summary><div class="liste">${weitereNachr.slice(0, 12).map((g) => `
      <a class="zeile" href="#/geschichte/${g.id}"><span>${tx(g.titel)}</span><span class="wert">${tagKurz(g.zeit)}</span></a>`).join("")}</div></details>` : ""}
    ${abo(`person/${p.id}`, p.name)}
    ${teilen(p.name, `person/${p.id}`)}`, p.name);
  sprungLinks();
  gesehen("person", p.id);
}
function sprungLinks() {
  document.querySelectorAll("[data-sprung]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault(); document.getElementById(a.dataset.sprung)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }));
}
async function wahlkreis(nr) {
  const w = await lade(`wahlkreise/${nr}.json`);
  seite(`<h1>Wahlkreis ${w.wahlkreis_nr}</h1><p class="leise">${esc(w.wahlkreis)}</p><div class="liste">${abgeordneteZeilen(w)}</div>`, `Wahlkreis ${nr}`);
}

function aussageZeile(a) {
  const b = a.belegpruefung;
  return `<a class="zeile" href="#/aussage/${a.id}"><span>${a.person ? `<b>${esc(a.person)}</b>${a.partei ? ` (${esc(a.partei)})` : ""}<br>` : ""}„${esc(a.wortlaut)}“</span>
    <span class="wert">${b ? kat(b.kategorie) : datum(a.datum)}</span></a>`;
}

async function aussage(id) {
  const a = await lade(`aussagen/${id}.json`);
  seite(`
    <p class="leise">${esc(a.art || "Aussage")} · ${datum(a.datum)}</p>
    <h1>${a.person ? `<a href="#/person/${a.person_id}">${esc(a.person)}</a>` : "Aussage"}</h1>
    ${a.partei ? `<p class="leise">${esc(a.partei)}</p>` : ""}
    <blockquote class="zitat">„${esc(a.wortlaut)}“</blockquote>
    ${a.protokoll_pdf ? `<div class="nachlesen"><a class="knopf-klein" href="${esc(a.protokoll_pdf)}" rel="noopener" target="_blank">Im Plenarprotokoll nachlesen${a.druckseite ? `, S. ${esc(a.druckseite)}` : ""}</a>
      <button class="knopf-klein" type="button" data-kopieren="${esc(a.wortlaut.slice(0, 60))}">Zitatanfang kopieren</button></div>
      <p class="quelle">Im PDF mit der Suche (Strg+F oder „Auf Seite suchen“) den Zitatanfang finden.${a.druckseite ? " Die Seitenzahl ist die gedruckte Seite der Rede." : ""}</p>` : ""}
    <p class="quelle">Quelle: <a href="${esc(a.quelle_url)}" rel="noopener" target="_blank">${esc(a.quelle_titel || a.quelle_url)}</a>${a.fundstelle && !/^ID\d+/.test(a.fundstelle) ? `, ${esc(a.fundstelle)}` : ""} · Belegstufe ${esc(a.stufe)}</p>
    ${(a.belegpruefungen || []).map((b) => `
      <div class="kasten-ki">${kiBadge} ${kat(b.kategorie)} ${b.gewissheit ? `<span class="leise">· ${esc(b.gewissheit)}</span>` : ""}
        ${b.faktensatz ? `<p><b>${tx(b.faktensatz, undefined, true)}</b></p>` : ""}
        ${b.einordnung ? `<p>${esc(b.einordnung)}</p>` : ""}
        ${b.begruendung ? `<details><summary>Begründung</summary><p>${esc(b.begruendung)}</p>${b.gegenindizien ? `<p><i>Was dagegen spricht:</i> ${esc(b.gegenindizien)}</p>` : ""}</details>` : ""}
        ${b.quelle_url ? `<p class="quelle">Geprüft an: <a href="${esc(b.quelle_url)}" rel="noopener" target="_blank">${esc(b.quelle || b.quelle_url)}</a></p>` : ""}
        <p class="quelle">${esc(b.hinweis || "")}</p></div>`).join("") || `<p class="leise">Noch nicht geprüft.</p>`}
    ${!(a.belegpruefungen || []).length ? `<p><a class="knopf-klein" href="#/feedback?art=vorschlag&text=${encodeURIComponent(`Bitte prüfen: Aussage ${a.id} (${a.person || ""}, ${a.datum || ""})\n„${kurz(a.wortlaut, 200)}“\n\nWarum: `)}">Prüfung vorschlagen</a></p>` : ""}
    ${(a.nachrichten || []).length ? `<h2>Passende Nachrichten</h2><div class="liste">${a.nachrichten.map((g) => `
      <a class="zeile" href="#/geschichte/${g.id}"><span>${tx(g.titel)}</span><span class="wert">${datum(g.zeit)}</span></a>`).join("")}</div>` : ""}
    ${teilen(`${a.person || "Aussage"}: „${a.wortlaut.slice(0, 80)}…“`, `aussage/${a.id}`)}`, a.person || "Aussage");
}

let zusagenFilter = { status: null, q: "", n: 50 };
async function zusagen() {
  const [bil, roh] = await Promise.all([lade("zusagen/bilanz.json"), lade("zusagen.json")]);
  // zuletzt geänderter Stand zuerst – Bewegung ist interessanter als die lange Liste „nicht begonnen“
  const alle = [...roh].sort((a, b) => (b.status_seit || "").localeCompare(a.status_seit || "") || a.id - b.id);
  const ns = bil.nach_status || {};
  const erledigt = (ns["umgesetzt"] || 0) + (ns["eingehalten"] || 0);
  const render = () => {
    const f = zusagenFilter;
    const t = alle.filter((z) => (!f.status || z.status === f.status) && (!f.q || z.text.toLowerCase().includes(f.q) || (UEB?.[z.text.trim()] || "").toLowerCase().includes(f.q)));
    document.getElementById("zliste").innerHTML = t.length ? `<div class="liste">${t.slice(0, f.n).map((z) => `
      <a class="zeile" href="#/zusage/${z.id}"><span>${tx(z.text)}</span><span class="wert">${status(z.status)}</span></a>`).join("")}</div>
      ${t.length > f.n ? `<button class="knopf-klein" id="mehr" type="button">Weitere ${zahl(Math.min(50, t.length - f.n))} von ${zahl(t.length - f.n)}</button>` : ""}`
      : `<p class="leer">Keine Zusage passt.</p>`;
    const mehr = document.getElementById("mehr");
    if (mehr) mehr.onclick = () => { f.n += 50; render(); };
  };
  seite(`
    <h1>Zusagen der Koalition</h1>
    <p class="kennzahl">${zahl(erledigt)} <span class="leise" style="font-size:1rem;font-weight:400">von ${zahl(bil.gesamt)} umgesetzt oder eingehalten</span></p>
    ${balken(STATUS_REIHE.map((s) => [ns[s] || 0, STATUS_BALKEN[s], s]))}
    <div class="chips" role="group" aria-label="Nach Stand filtern">
      <button class="chip" data-status="" aria-pressed="${!zusagenFilter.status}">Alle</button>
      ${STATUS_REIHE.map((s) => `<button class="chip" data-status="${esc(s)}" aria-pressed="${zusagenFilter.status === s}">${esc(s)}</button>`).join("")}
    </div>
    <div class="suche"><input id="zq" placeholder="In Zusagen suchen, z. B. Rente" aria-label="In Zusagen suchen" value="${esc(zusagenFilter.q)}"></div>
    <div id="zliste"></div>
    <p class="leise">Der Stand richtet sich nach Gesetzgebung (DIP), Haushalt und amtlichen Zahlen. <a href="#/methodik">Wie der Stand bestimmt wird</a></p>`, "Zusagen");
  document.querySelectorAll("[data-status]").forEach((b) => b.addEventListener("click", () => {
    zusagenFilter.status = b.dataset.status || null; zusagenFilter.n = 50;
    document.querySelectorAll("[data-status]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    render();
  }));
  document.getElementById("zq").addEventListener("input", (e) => { zusagenFilter.q = e.target.value.trim().toLowerCase(); zusagenFilter.n = 50; render(); });
  render();
}

async function themaInfo(key) {  // Schlüssel → {name, schluessel} aus themen/index.json
  if (!key) return null;
  const liste = await lade("themen/index.json").catch(() => []);
  for (const b of liste) {
    if (b.schluessel === key) return { name: b.name };  // Oberbereich: keine eigene Themenseite
    for (const t of b.themen || []) if (t.schluessel === key) return t;
  }
  return null;
}

async function zusage(id) {
  const z = await lade(`zusagen/${id}.json`);
  const th = await themaInfo(z.thema);
  seite(`
    <p class="leise"><a href="#/zusagen">Zusagen</a>${th ? ` · ${th.schluessel ? `<a href="#/thema/${esc(th.schluessel)}">${esc(th.name)}</a>` : esc(th.name)}` : z.thema ? ` · ${esc(z.thema)}` : ""}</p>
    <h1>${tx(z.text, undefined, true)}</h1>
    <p>${status(z.status)} ${z.status_seit ? `<span class="leise">seit ${datum(z.status_seit)}</span>` : ""}</p>
    ${z.wortlaut ? `<blockquote class="zitat">„${esc(z.wortlaut)}“</blockquote>` : ""}
    <p class="quelle">Quelle: <a href="${esc(z.quelle_url)}" rel="noopener" target="_blank">${esc(z.quelle_titel || "Koalitionsvertrag")}</a>${z.fundstelle ? `, ${esc(z.fundstelle)}` : ""}</p>
    ${z.frist_wortlaut || z.frist ? `<p class="leise">Frist: ${esc(z.frist_wortlaut || datum(z.frist))}</p>` : ""}
    ${(z.statusverlauf || []).length ? `<h2>Verlauf</h2><div class="liste">${z.statusverlauf.map((s) => `
      <div class="zeile"><span>${esc(s.von || "–")} → <b>${esc(s.nach)}</b><br><span class="quelle">${esc(s.grund || s.grundlage || "")}</span></span><span class="wert">${datum(s.zeit)}</span></div>`).join("")}</div>` : ""}
    ${(z.haushalt_befunde || []).length ? `<h2>Geld im Bundeshaushalt</h2><div class="liste">${z.haushalt_befunde.map((b) => `<div class="zeile"><span>${haushaltBefund(b)}</span></div>`).join("")}</div>` : ""}
    ${(z.nachrichten || []).length ? `<h2>In den Nachrichten</h2><div class="liste">${z.nachrichten.map((g) => `<a class="zeile" href="#/geschichte/${g.id}"><span>${tx(g.titel)}</span></a>`).join("")}</div>` : ""}
    ${teilen(z.text, `zusage/${z.id}`)}`, "Zusage");
}

const pct = (x) => `${Math.round(x * 100)} %`;
const mio = (x) => `${x.toLocaleString(LOC(), { maximumFractionDigits: 1 })} Mio. €`;
const GRUND_TEXT = {
  staatswohl: "Staatswohl", zustaendigkeit: "nicht zuständig", laufendes_verfahren: "laufendes Verfahren", eingestuft: "eingestuft",
  zumutbarkeit: "unzumutbarer Aufwand", noch_offen: "noch nicht entschieden", kernbereich: "Kernbereich der Regierung",
  rechte_dritter: "Rechte Dritter", sonstiges: "sonstiger Grund", keine_daten: "keine Daten",
};

function haushaltBefund(b) {
  return b.art === "ansatz_sinkt" ? `Ansatz sinkt von ${mio(b.von)} (${b.von_jahr}) auf ${mio(b.bis)} (${b.bis_jahr})`
    : `${b.jahr}: nur ${pct(b.anteil)} der Mittel ausgegeben (${mio(b.ist)} von ${mio(b.soll)})`;
}

function drehtuerZeile(x) {
  return `<div class="zeile"><span>${x.person_id ? `<a href="#/person/${x.person_id}"><b>${esc(x.name)}</b></a>` : `<b>${esc(x.name)}</b>`}
    <br><span class="quelle">früher: ${esc(x.funktion || x.frueher || "")}${x.ende ? ` (bis ${esc(x.ende.slice(0, 7))})` : ""}</span>
    <br>jetzt: ${esc(x.jetzt_rolle)} für <b>${esc(x.organisation)}</b>${x.vorhaben ? ` <span class="leise">· meldet Lobbyarbeit zu ${x.vorhaben} Gesetzesvorhaben</span>` : ""}
    ${x.quelle ? `<br><a class="quelle" href="${esc(x.quelle)}" rel="noopener" target="_blank">Lobbyregister ${esc(x.register_nr)}</a>` : ""}</span>
    <span class="wert"><span class="badge">${esc(x.frueher || "")}</span></span></div>`;
}

async function hinschauenSeite() {
  const h = await lade("hinschauen.json");
  const a = h.antwortverhalten;
  const zeileAnteil = (e) => `<div class="zeile"><span>${esc(e.name)}<br><span class="quelle">${e.fragen.toLocaleString(LOC())} Fragen${
    Object.keys(e.verweigert_gruende || {}).length ? ` · ${esc(T("häufigste Gründe:"))} ` + Object.entries(e.verweigert_gruende).slice(0, 3).map(([g, n]) => `${esc(T(GRUND_TEXT[g] || g))} (${n})`).join(", ") : ""}</span>
    ${e.anteil_verweigert != null ? balken([[e.bewertung["verweigert mit begründung"] || 0, "b-schlecht", "verweigert"], [e.bewertung["keine erkenntnisse"] || 0, "b-mittel", "keine Erkenntnisse"], [e.fragen - (e.bewertung["verweigert mit begründung"] || 0) - (e.bewertung["keine erkenntnisse"] || 0), "b-gut", "beantwortet oder verwiesen"]]) : ""}</span>
    <span class="wert">${e.anteil_verweigert != null ? `${pct(e.anteil_verweigert)} verweigert<br><span class="leise">${pct(e.spanne_verweigert[0])}–${pct(e.spanne_verweigert[1])}</span>` : "zu wenige Fragen"}</span></div>`;
  const leitung = h.drehtuer.filter((x) => x.ebene === "Mandat oder Leitung"), mitarbeit = h.drehtuer.filter((x) => x.ebene !== "Mandat oder Leitung");
  const offen = h.zusagen_haushalt.filter((z) => !z.erledigt), erledigt = h.zusagen_haushalt.filter((z) => z.erledigt);
  const zusageZeile = (z) => `<a class="zeile" href="#/zusage/${z.zusage_id}"><span>${tx(z.text, kurz)}<br>${z.befunde.map((b) => `<span class="quelle">${haushaltBefund(b)}</span>`).join("<br>")}</span><span class="wert">${status(z.status)}</span></a>`;
  seite(`
    <p class="leise"><a href="#/themen">Themen</a></p>
    <h1>Hinschauen</h1>
    <p class="leise">Was Politik und Regierung selbst selten hervorheben, aus amtlichen Quellen zusammengestellt. Wertfrei: Wir stellen Tatsachen nebeneinander und sagen nichts über Gründe oder Absichten.</p>
    <nav class="ressorts" aria-label="Abschnitte">${[["ab-antworten", "Antworten der Regierung"], ["ab-drehtuer", "Drehtür"], ["ab-spende", "Spende und Lobby"], ["ab-kurs", "Kurswechsel"], ["ab-zusagen", "Zusagen und Geld"]]
      .map(([id, n]) => `<a href="#/hinschauen" data-sprung="${id}">${n}</a>`).join("")}</nav>

    <h2 id="ab-antworten">Wie die Regierung Anfragen beantwortet</h2>
    <p class="leise">${a.anfragen.toLocaleString(LOC())} Antworten auf Kleine Anfragen dieser Wahlperiode, ${a.fragen.toLocaleString(LOC())} Einzelfragen. Anteile ab ${a.mindestzahl} Fragen, mit Unsicherheitsspanne.</p>
    <div class="kasten-ki">${kiBadge}<p>${esc(a.hinweis)}</p></div>
    <h3>Nach fragender Fraktion</h3>${mehr(a.fraktionen.filter((e) => e.anteil_verweigert != null), 6, zeileAnteil)}
    <h3>Nach Ministerium</h3>${mehr(a.ressorts.filter((e) => e.anteil_verweigert != null).sort((x, y) => y.anteil_verweigert - x.anteil_verweigert), 6, zeileAnteil)}

    <h2 id="ab-drehtuer">Drehtür: von Politik und Verwaltung in die Lobbyarbeit</h2>
    <p class="leise">Personen, die laut Lobbyregister heute für eine Organisation Interessen vertreten und früher im Bundestag, in der Bundesregierung oder in der Bundesverwaltung tätig waren. Die Angaben machen die Organisationen selbst.</p>
    <h3>Früheres Mandat oder leitende Funktion (${leitung.length})</h3>${mehr(leitung, 8, drehtuerZeile)}
    ${mitarbeit.length ? `<details><summary>Frühere Mitarbeit, z. B. in Abgeordnetenbüros oder Ministerien (${mitarbeit.length})</summary>${mehr(mitarbeit, 15, drehtuerZeile)}</details>`
      : h.drehtuer_mitarbeit_anzahl ? `<p class="leise">Dazu ${h.drehtuer_mitarbeit_anzahl} Einträge von früheren Mitarbeitern in Abgeordnetenbüros oder Ministerien; zum Schutz dieser Personen hier ohne Namen.</p>` : ""}

    <h2 id="ab-spende">Spende und Lobbyarbeit zum selben Gesetz</h2>
    <p class="leise">Eine Organisation hat an eine Partei gespendet (Rechenschaftsberichte, Bundestag) und meldet im Lobbyregister Interessenvertretung zu einem Gesetz, über das der Bundestag abgestimmt hat. Zur Einordnung, ohne Aussage über Ursache und Wirkung.</p>
    ${(h.spende_lobby || []).length ? mehr(h.spende_lobby, 6, (e) => `<div class="zeile"><span><b>${esc(e.organisation)}</b> → ${esc(PARTEI_KURZ(e.partei))}: ${Math.round(e.summe).toLocaleString(LOC())} € in ${e.spenden.length} Spende${e.spenden.length > 1 ? "n" : ""} (${e.spenden.map((x) => datum(x.datum)).join(", ")})
      <br><span class="quelle">Lobbyarbeit: ${esc(kurz(e.lobbyvorhaben || "", 160))}</span>
      ${e.abstimmungen.map((a) => `<br><span class="quelle">Abstimmung: ${esc(kurz(a.titel, 90))} (${datum(a.datum)}, ${esc(a.ergebnis || "")})${a.fraktion ? ` · Fraktion ${esc(a.fraktion.fraktion)}: ${["ja", "nein", "enthaltung"].filter((k) => a.fraktion.zahlen[k]).map((k) => `${a.fraktion.zahlen[k]} ${k === "enthaltung" ? "Enthaltung" : k === "ja" ? "Ja" : "Nein"}`).join(", ")}` : ""}</span>`).join("")}
      ${e.vorgang_id ? `<br><a class="quelle" href="#/gesetz/${e.vorgang_id}">Weg des Gesetzes</a>` : ""}</span></div>`) : `<p class="leer">Zurzeit keine Fälle.</p>`}

    ${h.kurswechsel ? `<h2 id="ab-kurs">Kurswechsel in Wahlprogrammen</h2>
    <p class="leise">Zur selben Frage steht im neueren Wahlprogramm das Gegenteil des älteren. Kleinere Änderungen (Verschärfung, Ergänzung) gibt es bei allen Parteien häufig, zusammen ${Object.values(h.kurswechsel.anders_je_partei).reduce((a, b) => a + b, 0)}; sie sind hier nicht aufgeführt.</p>
    <div class="kasten-ki">${kiBadge}<p>${esc(h.kurswechsel.hinweis)}</p></div>
    <div class="liste">${h.kurswechsel.gegenteil.map((k) => `<div class="zeile"><span><b>${esc(PARTEI_KURZ(k.partei))}</b>: ${esc(k.frage)}<br><span class="quelle">${esc(k.einordnung || "")}</span></span><span class="wert">${k.von} → ${k.bis}</span></div>`).join("")}</div>` : ""}

    <h2 id="ab-zusagen">Zusagen und Geld</h2>
    <p class="leise">Zusagen mit zugeordnetem Haushaltstitel: Der Ansatz sinkt um mindestens 25 % gegenüber dem Vorjahr, oder weniger als 80 % der Mittel wurden ausgegeben. Quelle: Bundeshaushalt und Haushaltsrechnung.</p>
    ${offen.length ? `<h3>Noch nicht erfüllt</h3>${mehr(offen, 8, zusageZeile)}` : ""}
    ${erledigt.length ? `<h3>Als erfüllt bewertet</h3>${mehr(erledigt, 5, zusageZeile)}` : ""}
    ${teilen("Hinschauen", "hinschauen/uebersicht")}`, "Hinschauen");
  document.querySelectorAll("[data-sprung]").forEach((x) => x.addEventListener("click", (e) => {
    e.preventDefault(); document.getElementById(x.dataset.sprung)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }));
}

let fcFilter = { k: null, q: "", n: 40 };
// ---------- Themen: alles zu einem Thema gebündelt ----------
const HALTUNG_TEXT = { "dafür": "dafür", "dagegen": "dagegen", "bedingt": "bedingt", "unklar": "unklar" };
const HALTUNG_KLASSE = { "dafür": "b-gut", "dagegen": "b-schlecht", "bedingt": "b-mittel" };
const PARTEI_KURZ = (p) => ({ "CDU, CSU": "Union", "BÜNDNIS 90/DIE GRÜNEN": "Grüne" }[p] || p);

async function themen() {
  const [liste, bil] = await Promise.all([lade("themen/index.json"), lade("zusagen/bilanz.json").catch(() => ({}))]);
  const ns = bil.nach_status || {};
  const erledigt = (ns["umgesetzt"] || 0) + (ns["eingehalten"] || 0);
  const alle = liste.flatMap((o) => o.themen);
  const maxA = Math.max(1, ...alle.map((t) => t.aktivitaet || 0));
  const aktiv = alle.filter((t) => t.nachrichten).sort((a, b) => (b.nachrichten - a.nachrichten) || (b.aktivitaet - a.aktivitaet)).slice(0, 8);
  const kachel = (t) => `<a class="thema-kachel${t.aktivitaet ? "" : " ruhig"}" href="#/thema/${t.schluessel}" data-name="${esc(t.name.toLowerCase())}">
      <span class="tk-name">${esc(t.name)}</span>
      <span class="tb" aria-hidden="true"><i style="width:${Math.max(4, Math.round(100 * Math.sqrt((t.aktivitaet || 0) / maxA)))}%"></i></span>
      <span class="tk-info">${t.nachrichten ? ichip("nachrichten", t.nachrichten, t.nachrichten === 1 ? "Nachricht" : "Nachrichten") : ""}${t.gesetze_auf_dem_weg ? ichip("gesetz", t.gesetze_auf_dem_weg, "Gesetze auf dem Weg") : ""}${!t.nachrichten && !t.gesetze_auf_dem_weg ? `<span class="leise">${esc("zurzeit ruhig")}</span>` : ""}</span></a>`;
  seite(`
    <h1>Themen</h1>
    <form class="suche" role="search" aria-label="Themensuche" id="themensuche"><input id="tq" placeholder="Thema suchen, z. B. Rente" aria-label="Thema suchen"></form>
    ${aktiv.length ? `<div id="gerade"><h2>Gerade in den Nachrichten</h2><div class="chips">${aktiv.map((t) => `<a class="chip" href="#/thema/${t.schluessel}">${esc(t.name)}<span class="leise">${zahl(t.nachrichten)}</span></a>`).join("")}</div></div>` : ""}
    <div class="kacheln" id="werkzeuge">
      <a class="kachel" href="#/zusagen"><span class="kachel-titel">${icon("zusage")} Zusagen</span>
        <span class="kachel-wert">${zahl(erledigt)} <small>von ${zahl(bil.gesamt || 0)}</small></span><span class="leise">umgesetzt oder eingehalten</span></a>
      <a class="kachel" href="#/faktencheck"><span class="kachel-titel">${icon("stimmen")} Faktenchecks</span><span class="leise">Aussagen mit Quelle geprüft</span></a>
      <a class="kachel" href="#/hinschauen"><span class="kachel-titel">${icon("bundestag")} Hinschauen</span><span class="leise">Antworten der Regierung, Lobby, Geld</span></a>
      <a class="kachel" href="#/kalender"><span class="kachel-titel">${icon("verlauf")} Kalender</span><span class="leise">Was ändert sich wann?</span></a>
    </div>
    <div id="themenliste">${liste.map((o) => `
      <section class="themenfeld" data-name="${esc((o.name + " " + o.themen.map((t) => t.name).join(" ")).toLowerCase())}">
        <h2>${esc(o.name)}</h2>
        <div class="themen-gitter">${o.themen.map(kachel).join("")}</div>
      </section>`).join("")}</div>
    <p class="quelle">Balken: Aktivität der letzten 14 Tage aus Nachrichten, Aussagen im Bundestag und laufenden Gesetzen.</p>`, "Themen");
  document.getElementById("tq").addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    for (const id of ["gerade", "werkzeuge"]) { const el = document.getElementById(id); if (el) el.hidden = !!q; }
    document.querySelectorAll(".themenfeld").forEach((sec) => {
      let sichtbar = 0;
      sec.querySelectorAll("a.thema-kachel").forEach((a) => { const ok = !q || a.dataset.name.includes(q) || sec.dataset.name.startsWith(q); a.hidden = !ok; sichtbar += ok; });
      sec.hidden = !sichtbar;
    });
  });
}
// Lange Listen: die ersten n zeigen, der Rest aufklappbar; Zitate gekürzt
const kurz = (x, n = 170) => { const t = String(x ?? ""); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, "") + " …" : t; };
function mehr(xs, n, zeile, nennung = "weitere") {
  if (!xs.length) return "";
  const a = xs.slice(0, n).map(zeile).join(""), b = xs.slice(n).map(zeile).join("");
  return `<div class="liste">${a}</div>${b ? `<details><summary>${xs.length - n} ${nennung} anzeigen</summary><div class="liste">${b}</div></details>` : ""}`;
}

const BEFUND_TEXT = {
  gegensaetzlich: "gegensätzlich", gegensaetzlich_unsicher: "gegensätzlich (unsicher)",
  fehlt_bei_abstimmung: "nicht abgestimmt", interesse_thema: "offengelegtes Interesse",
  spende_lobby: "Spende und Lobbyarbeit",
};

async function thema(key) {
  const t = await lade(`themen/${key}.json`);
  const g = t.gesetze || {};
  const weg = g.auf_dem_weg || [], kraft = g.in_kraft || [];
  const gz = await Promise.all(weg.slice(0, 3).map((v) => lade(`gesetze/${v.dip_id}.json`).catch(() => null)));
  const gesetzZeile = (v) => `<a class="zeile" href="#/gesetz/${v.dip_id}"><span>${esc(kurz(v.titel, 140))}<br><span class="quelle">${esc(v.stand || "")}${v.datum ? ` · ${datum(v.datum)}` : ""}</span></span></a>`;
  const parteien = [...new Set((t.haltung || []).flatMap((h) => Object.keys(h.parteien)))].sort();
  const zb = t.zusagen?.bilanz || {}, zn = Object.values(zb).reduce((a, b) => a + b, 0);
  const zErl = (zb["umgesetzt"] || 0) + (zb["eingehalten"] || 0);
  const nachr = t.nachrichten || [], fc = t.faktenchecks || [], bef = t.befunde || [];
  const abschnitte = [["gesetze", "Gesetze", weg.length || kraft.length], ["haltung", "Parteien", (t.haltung || []).length], ["nachrichten", "Nachrichten", nachr.length],
    ["faktenchecks", "Faktenchecks", fc.length], ["zusagen", "Zusagen", zn], ["hinschauen", "Hinschauen", bef.length], ["kontext", "Kontext", 1]].filter((x) => x[2]);
  const zitat = (a) => `<a class="stimme" href="#/aussage/${a.id}"><span class="stimme-kopf">${avatar(a.person, a.partei)}<span><b>${esc(a.person)}</b>${a.partei ? `<span class="leise"> · ${esc(PARTEI_KURZ(a.partei))}</span>` : ""}<br><span class="leise">${datum(a.datum)}</span></span></span>
    <q>${esc(kurz(a.wortlaut, 200))}</q></a>`;
  seite(`
    <p class="leise"><a href="#/themen">← Themen</a> · ${esc(t.oberthema.name)}</p>
    <h1>${esc(t.name)}</h1>
    ${t.definition ? `<p class="leise unter-h1">${esc(t.definition)}</p>` : ""}
    <div class="titel-aktionen">${folgenKnopf("thema", key, t.name)}</div>
    <div class="kacheln vier">
      <a class="kachel" href="#nachrichten" data-sprung="nachrichten"><span class="kachel-titel">${icon("nachrichten")} Nachrichten</span><span class="kachel-wert">${zahl(nachr.length)}</span><span class="leise">letzte 14 Tage</span></a>
      <a class="kachel" href="#gesetze" data-sprung="gesetze"><span class="kachel-titel">${icon("gesetz")} Gesetze</span><span class="kachel-wert">${zahl(weg.length)}</span><span class="leise">auf dem Weg · ${zahl(kraft.length)} in Kraft</span></a>
      ${zn ? `<a class="kachel" href="#zusagen" data-sprung="zusagen"><span class="kachel-titel">${icon("zusage")} Zusagen</span><span class="kachel-wert">${zahl(zErl)} <small>von ${zahl(zn)}</small></span><span class="leise">umgesetzt</span></a>` : ""}
      ${fc.length ? `<a class="kachel" href="#faktenchecks" data-sprung="faktenchecks"><span class="kachel-titel">${icon("stimmen")} Faktenchecks</span><span class="kachel-wert">${zahl(fc.length)}</span><span class="leise">geprüfte Aussagen</span></a>` : ""}
    </div>
    <nav class="ressorts" aria-label="Abschnitte">${abschnitte.map(([id, n]) => `<a href="#/thema/${key}" data-sprung="${id}">${n}</a>`).join("")}</nav>

    <h2 id="gesetze">Gesetze</h2>
    ${weg.length ? `<h3>Auf dem Weg</h3>${weg.slice(0, 3).map((v, i) => `<a class="karte kompakt" href="#/gesetz/${v.dip_id}"><h3 class="karten-titel">${esc(kurz(v.titel, 140))}</h3>
      ${gz[i] ? gesetzStufen(gz[i]) : `<p class="leise">${esc(v.stand || "")}</p>`}</a>`).join("")}
      ${weg.length > 3 ? `<details><summary>${weg.length - 3} weitere anzeigen</summary><div class="liste">${weg.slice(3).map(gesetzZeile).join("")}</div></details>` : ""}` : ""}
    ${kraft.length ? `<h3>In Kraft</h3>${mehr(kraft, 3, gesetzZeile)}` : ""}
    ${(g.gescheitert || []).length ? `<details><summary>Abgelehnt oder erledigt (${g.gescheitert.length})</summary><div class="liste">${g.gescheitert.map(gesetzZeile).join("")}</div></details>` : ""}
    ${!weg.length && !kraft.length ? `<p class="leer">In dieser Wahlperiode noch keine Gesetze zu diesem Thema.</p>` : ""}

    ${(t.haltung || []).length ? `<h2 id="haltung">Haltung der Parteien</h2><p class="leise">Aus den Wahlprogrammen 2025.</p>
      <div class="tabelle-rollen" tabindex="0" role="region" aria-label="Haltung der Parteien, Tabelle"><table class="haltung"><thead><tr><th>Frage</th>${parteien.map((p) => `<th><span class="partei-punkt inline" style="--pf:${PARTEI_FARBE[p] || PARTEI_FARBE[PARTEI_KURZ(p)] || (p.startsWith("CDU") ? PARTEI_FARBE.CDU : "var(--neutral)")}" aria-hidden="true"></span>${esc(PARTEI_KURZ(p))}</th>`).join("")}</tr></thead><tbody>
      ${t.haltung.slice(0, 15).map((h) => `<tr><td>${esc(h.frage)}</td>${parteien.map((p) => { const x = h.parteien[p]; return `<td>${x ? `<span class="punkt ${HALTUNG_KLASSE[x] || "b-neutral"}" title="${esc(x)}"></span><span class="sr">${esc(x)}</span>` : "–"}</td>`; }).join("")}</tr>`).join("")}
      </tbody></table></div><p class="legende"><span><i class="b-gut"></i>dafür</span><span><i class="b-schlecht"></i>dagegen</span><span><i class="b-mittel"></i>bedingt</span><span><i class="b-neutral"></i>unklar</span><span>– nicht im Programm</span></p>` : ""}

    ${nachr.length ? `<h2 id="nachrichten">Nachrichten</h2>${mehr(nachr, 4, (n) => `<a class="zeile" href="#/geschichte/${n.id}"><span>${tx(n.titel)}<br><span class="leise">${zahl(n.medien)} Medien</span></span><span class="wert">${tagKurz(n.zeit)}</span></a>`)}` : ""}

    ${fc.length ? `<h2 id="faktenchecks">Faktenchecks</h2><div class="pruef-liste">${fc.slice(0, 4).map((f) => `
      <a class="pruef k-${slug(f.kategorie)}" href="#/aussage/${f.aussage_id}"><span class="pruef-zeichen" aria-hidden="true">${/GEDECKT$/.test(f.kategorie) && !/NICHT/.test(f.kategorie) ? "✓" : "!"}</span>
        <span><b>${esc(f.person)}</b>: „${esc(kurz(f.wortlaut, 140))}“${f.faktensatz ? `<br><span class="quelle">${tx(f.faktensatz)}</span>` : ""}<span class="kat-unten">${kat(f.kategorie)}</span></span></a>`).join("")}</div>
      <p class="leise"><a href="#/faktencheck">Alle Faktenchecks</a></p>` : ""}

    ${zn ? `<h2 id="zusagen">Zusagen im Koalitionsvertrag</h2>${balken(STATUS_REIHE.map((s) => [zb[s] || 0, STATUS_BALKEN[s], s]))}
      ${mehr(t.zusagen.liste, 3, (z) => `<a class="zeile" href="#/zusage/${z.id}"><span>${tx(z.text, kurz)}</span><span class="wert">${status(z.status)}</span></a>`)}` : ""}

    ${bef.length ? `<h2 id="hinschauen">Hinschauen</h2><p class="leise">Belegte Gegenüberstellungen aus Reden, Abstimmungen und offengelegten Angaben, ohne Wertung. Gleiche Regeln für alle.</p>
      ${mehr(bef, 3, (b) => `<div class="zeile"><span><b>${esc(b.person)}</b>: „${esc(kurz(b.wortlaut))}“<br>
      <span class="quelle">${b.abstimmung ? `Abstimmung: ${esc(b.abstimmung)}${b.stimme ? ` – Stimme ${esc(b.stimme === "ja" ? "Ja" : b.stimme === "nein" ? "Nein" : b.stimme)}` : ""}${b.entschuldigt ? " (entschuldigt)" : ""}` : ""}${b.organisation ? `Angabe: ${esc(b.organisation)}` : ""}</span></span>
      <span class="wert"><span class="badge">${esc(BEFUND_TEXT[b.art] || b.art)}</span></span></div>`)}` : ""}

    <h2 id="kontext">Kontext</h2>
    ${(t.verwandt || []).length ? `<p class="leise">Hängt oft zusammen mit</p><div class="chips umbruch">${t.verwandt.map((v) => `<a class="chip" href="#/thema/${v.schluessel}">${esc(v.name)}</a>`).join("")}</div>` : ""}
    ${(t.aussagen || []).length ? `<h3>Neueste Aussagen</h3><div class="stimmen">${t.aussagen.slice(0, 3).map(zitat).join("")}</div>
      ${t.aussagen.length > 3 ? `<details><summary>${t.aussagen.length - 3} weitere anzeigen</summary><div class="stimmen">${t.aussagen.slice(3, 20).map(zitat).join("")}</div></details>` : ""}` : ""}
    ${(t.lobby || []).length ? `<details><summary>${esc(`Gemeldete Lobbyarbeit zu Gesetzen dieses Themas (${t.lobby.length})`)}</summary><div class="liste">${t.lobby.map((o) => `<div class="zeile"><span>${esc(o.name)}</span><span class="wert">${o.vorhaben} Vorhaben</span></div>`).join("")}</div>
      <p class="quelle">Quelle: Lobbyregister des Deutschen Bundestages. Zur Einordnung, ohne Aussage über Wirkung.</p></details>` : ""}
    ${abo(`thema/${key}`, t.name)}
    ${teilen(t.name, `thema/${key}`)}`, t.name);
  gesehen("thema", key);
  sprungLinks();
}
async function faktencheck() {
  const alle = await lade("aussagen/geprueft.json");
  const zaehl = {};
  alle.forEach((a) => { const k = a.belegpruefung.kategorie; zaehl[k] = (zaehl[k] || 0) + 1; });
  const reihe = ["GEDECKT", "VERKÜRZT", "ZUGESPITZT", "NICHT GEDECKT", "NICHT PRÜFBAR", "QUELLE NICHT AUFFINDBAR"];
  const render = () => {
    const f = fcFilter;
    const t = alle.filter((a) => (!f.k || a.belegpruefung.kategorie === f.k) &&
      (!f.q || `${a.wortlaut} ${a.person} ${a.partei}`.toLowerCase().includes(f.q)));
    document.getElementById("fliste").innerHTML = t.length ? `<div class="liste">${t.slice(0, f.n).map(aussageZeile).join("")}</div>
      ${t.length > f.n ? `<button class="knopf-klein" id="fmehr" type="button">Weitere anzeigen</button>` : ""}` : `<p class="leer">Nichts gefunden.</p>`;
    const m = document.getElementById("fmehr");
    if (m) m.onclick = () => { f.n += 40; render(); };
  };
  seite(`
    <h1>Faktencheck</h1>
    <p class="leise">Aussagen, die sich auf eine Quelle berufen, werden an dieser Quelle geprüft. Gleiche Regeln für alle Parteien.</p>
    ${balken([[zaehl["GEDECKT"] || 0, "b-gut", "gedeckt"], [(zaehl["VERKÜRZT"] || 0) + (zaehl["ZUGESPITZT"] || 0), "b-mittel", "verkürzt/zugespitzt"],
      [zaehl["NICHT GEDECKT"] || 0, "b-schlecht", "nicht gedeckt"], [(zaehl["NICHT PRÜFBAR"] || 0) + (zaehl["QUELLE NICHT AUFFINDBAR"] || 0), "b-neutral", "nicht prüfbar"]])}
    <div class="chips" role="group" aria-label="Nach Ergebnis filtern">
      <button class="chip" data-k="" aria-pressed="${!fcFilter.k}">Alle</button>
      ${reihe.filter((k) => zaehl[k]).map((k) => `<button class="chip" data-k="${esc(k)}" aria-pressed="${fcFilter.k === k}">${esc(KATEGORIE_TEXT[k])} (${zaehl[k]})</button>`).join("")}
    </div>
    <div class="suche"><input id="fq" placeholder="Suche nach Wort, Person oder Partei" aria-label="Faktenchecks durchsuchen" value="${esc(fcFilter.q)}"></div>
    <div id="fliste"></div>
    <p class="leise">${kiBadge} Die Einordnung erstellt eine KI nach festen Regeln; Zitat und Quelle sind immer verlinkt. <a href="#/methodik">Methodik</a></p>
    <p><a class="knopf-klein" href="#/feedback?art=vorschlag&text=${encodeURIComponent("Bitte prüfen (Wer, wann, wo – mit Link):\n")}">Aussage zur Prüfung vorschlagen</a></p>`, "Faktencheck");
  document.querySelectorAll("[data-k]").forEach((b) => b.addEventListener("click", () => {
    fcFilter.k = b.dataset.k || null; fcFilter.n = 40;
    document.querySelectorAll("[data-k]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    render();
  }));
  document.getElementById("fq").addEventListener("input", (e) => { fcFilter.q = e.target.value.trim().toLowerCase(); fcFilter.n = 40; render(); });
  render();
}

// Weg eines Gesetzes als Stufen: Entwurf → Bundestag → Bundesrat → Verkündet → In Kraft (aus dem amtlichen Verlauf)
function gesetzStufen(v) {
  const vl = v.verlauf || [];
  const heute = new Date().toISOString().slice(0, 10);
  const gescheitert = /Abgelehnt|erledigt|Einbringung abgelehnt|Zustimmung versagt/.test(v.beratungsstand || "");
  const bt = vl.find((x) => x.organ === "Bundestag" && /3\. Beratung/.test(x.schritt) && /Annahme|angenommen/i.test(x.beschluss || ""));
  const br = vl.find((x) => x.organ === "Bundesrat" && /2\. Durchgang/.test(x.schritt));
  const vk = vl.find((x) => /Verkündung/.test(x.schritt));
  const vkd = vl.find((x) => /Verkündung/.test(x.schritt))?.datum || v.verkuendet || "";
  // Rückwirkende Teile (vor der Verkündung) nicht als „In Kraft“-Datum zeigen
  const alleInk = (v.inkrafttreten || []).map((x) => x.datum).filter(Boolean).sort();
  const ink = alleInk.filter((d) => !vkd || d >= vkd.slice(0, 10)).length ? alleInk.filter((d) => !vkd || d >= vkd.slice(0, 10)) : alleInk;
  const inKraft = vk && ink.length && ink[0] <= heute;
  const stufen = [
    ["Entwurf", vl[0]?.datum, true],
    ["Bundestag", bt?.datum, !!bt],
    ["Bundesrat", br?.datum, !!br],
    ["Verkündet", vk?.datum || v.verkuendet, !!vk || !!v.verkuendet],
    ["In Kraft", ink[0], !!inKraft],
  ];
  const aktuell = gescheitert ? -1 : stufen.findIndex((x) => !x[2]);
  return `<ol class="stufen${gescheitert ? " gescheitert" : ""}" aria-label="Weg des Gesetzes">${stufen.map(([n, d, ok], i) => `
    <li class="${ok ? "fertig" : i === aktuell ? "jetzt" : ""}"${i === aktuell ? ' aria-current="step"' : ""}><span class="stufe-punkt" aria-hidden="true"></span>
      <span class="stufe-name">${esc(T(n))}</span><span class="stufe-datum">${d ? datum(d) : i === aktuell && n === "In Kraft" && ink[0] ? datum(ink[0]) : ""}</span></li>`).join("")}</ol>
    ${gescheitert ? `<p class="hinweis">${esc(v.beratungsstand)}</p>` : ""}`;
}

async function gesetz(id) {
  const v = await lade(`gesetze/${id}.json`);
  const ein = v.kurz && SPRACHE === "de" ? (EINFACH ?? (EINFACH = await lade("uebersetzungen/einfach.json").catch(() => ({}))))[v.kurz.trim()] : null;
  const teile = (v.inkrafttreten || []).filter((x) => x.erlaeuterung);
  seite(`
    <p class="leise">${esc(v.vorgangstyp || "Vorgang")} · ${esc((v.initiative || []).join?.(", ") ?? v.initiative ?? "")}</p>
    <h1>${esc(v.titel)}</h1>
    <div class="titel-aktionen">${folgenKnopf("gesetz", v.dip_id, v.titel)}</div>
    ${gesetzStufen(v)}
    ${v.kurz ? `<div class="kasten-ki">${ein ? `<p>${esc(ein)}</p><p class="quelle">${kiBadge} Einfache Sprache · <span>Amtlicher Kurzinhalt</span>: ${esc(v.kurz)}</p>` : `<p>${tx(v.kurz)}</p><p class="quelle">Amtlicher Kurzinhalt (DIP)</p>`}</div>` : ""}
    ${teile.length ? `<p class="leise">In Kraft in Teilen: ${teile.map((x) => `${esc(x.erlaeuterung)} ab ${datum(x.datum)}`).join(" · ")}</p>` : ""}
    <p class="leise">Stand: ${esc(v.beratungsstand || "")}</p>
    ${(v.abstimmungen || []).length ? `<h2>Namentliche Abstimmungen</h2>${v.abstimmungen.map(abstimmungKarte).join("")}` : ""}
    ${(v.nachrichten || []).length ? `<h2>In den Nachrichten</h2><div class="liste">${v.nachrichten.map((g) => `<a class="zeile" href="#/geschichte/${g.id}"><span>${tx(g.titel)}</span></a>`).join("")}</div>` : ""}
    ${(v.verlauf || []).length ? `<details><summary>Alle Schritte (${v.verlauf.length})</summary><div class="liste">${v.verlauf.map((x) => `
      <div class="zeile"><span><b>${esc(x.organ)}</b>: ${esc(x.schritt)}${x.beschluss ? `<br><span class="quelle">${esc(x.beschluss)}</span>` : ""}</span><span class="wert">${datum(x.datum)}</span></div>`).join("")}</div></details>` : ""}
    <p class="quelle">Quelle: <a href="${esc(v.dip_url)}" rel="noopener" target="_blank">Deutscher Bundestag/Bundesrat – DIP</a></p>
    ${teilen(v.titel, `gesetz/${v.dip_id}`)}`, v.titel);
  gesehen("gesetz", v.dip_id);
}

async function methodik() {
  const [m, h] = await Promise.all([lade("meta.json"), lade("heute.json").catch(() => null)]);
  const r = h?.regeln;
  const G = { breite: "Wie viele verschiedene Medien berichten", spektrum: "Wie viele der drei Mediengruppen berichten",
    politik: "Bezug zu Bundestag, Abstimmungen, Koalitionszusagen, Aussagen von Politikern", aktualitaet: "Anteil der Meldungen aus den letzten 6 Stunden",
    umfang: "Zahl der Meldungen (Lokalteil)", dauer: "An wie vielen Tagen berichtet wurde (Woche)" };
  seite(`
    <h1>So arbeitet Faktenlage</h1>
    <p>Faktenlage sammelt, was Politikerinnen und Politiker im Bundestag, in Programmen und Interviews sagen, und was im Parlament beschlossen wird. Jede Aussage steht mit Wortlaut und Link zur Quelle.</p>
    <h2>Belegstufen</h2><div class="liste">${Object.entries(m.stufen || {}).map(([k, v]) => `<div class="zeile"><span>${esc(v)}</span><span class="wert">Stufe ${esc(k)}</span></div>`).join("")}</div>
    <h2>Faktencheck</h2><div class="liste">${Object.entries(KATEGORIE_ERKL).map(([k, v]) => `<div class="zeile"><span>${esc(v)}</span><span class="wert">${kat(k)}</span></div>`).join("")}</div>
    <p>${kiBadge} ${esc(m.hinweis)}</p>
    <p>Für alle Parteien gelten dieselben Regeln. Es gibt keine Gesamtnote für Personen oder Medien.</p>
    ${r ? `<h2 id="auswahl">Wie die Themen ausgewählt werden</h2>
      <p>Keine Redaktion und keine KI wählt aus, sondern feste Regeln. Ein Thema ist ein Ereignis mit allen Geschichten dazu aus den letzten ${r.zeitraum_stunden} Stunden. Jedes Thema bekommt Teilnoten zwischen 0 und 1:</p>
      <div class="liste">${Object.entries(r.gewichte).map(([k, v]) => `<div class="zeile"><span>${esc(G[k] || k)}</span><span class="wert">${Math.round(v * 100)} %</span></div>`).join("")}</div>
      <p>Es gibt keine feste Zahl. Auf die Titelseite kommt jedes Thema mit einer Gesamtnote ab ${Math.round(r.schwelle * 100)} von 100 – an ruhigen Tagen wenige, an Tagen mit viel Geschehen mehr, mindestens ${r.mindestens} und höchstens ${r.hoechstens}, damit es eine Zusammenfassung bleibt.
      Höchstens ein Drittel darf aus demselben Themenfeld stammen, höchstens ein Drittel ohne Deutschland-Bezug, und ein Thema braucht mindestens ${r.vielfalt.mindest_medien} verschiedene Medien. An jedem Punkt steht, warum er ausgewählt wurde.</p>
      <p>Die Ressorts (Politik, Ausland, Wirtschaft &amp; Finanzen, Kultur, Wissen) folgen demselben Prinzip mit den Meldungen aus den Ressort-Feeds der Medien. Bei Kultur und Wissen genügt ein Medium, weil Feuilleton-Stücke meist Einzelstücke sind.
      Der Lokalteil zeigt die Regionalmeldungen des Bundeslands zu deinem Ort; statt der Zahl der Medien zählt dort die Zahl der Meldungen, und was deinen Ort oder Kreis nennt, steht oben.
      Der Wochenüberblick fasst die Themen der letzten sieben Tage zusammen; statt der Aktualität zählt dort, an wie vielen Tagen berichtet wurde.</p>
      <details><summary>Mediengruppen für die Teilnote „Spektrum“</summary>${Object.entries(r.gruppen).map(([g, ms]) => `<p><b>${esc(g)}:</b> ${esc(ms.join(", "))}</p>`).join("")}
      <p class="leise">Die Einteilung ist grob und dient nur dazu, zu erkennen, ob ein Thema von mehreren Seiten aufgegriffen wird. Sie ist kein Urteil über ein Medium.</p></details>` : ""}
    <h2 id="daten">Abonnieren und offene Daten</h2>
    ${TEST ? `<p class="hinweis">Testfassung: Die RSS-Feeds zum Abonnieren gibt es erst in der veröffentlichten Fassung. Offene Daten und Widget funktionieren mit dem Passwort.</p>` : `<p>Jedes Thema, jede Abgeordnete und die Titelseite gibt es als RSS-Feed, ohne Konto und ohne Tracking. Der Link steht unten auf der jeweiligen Seite.</p>`}
    ${m.profil === "oeffentlich" ? `<p>Zum Herunterladen (CSV): <a href="offene-daten/aussagen.csv">Aussagen</a>, <a href="offene-daten/zusagen.csv">Zusagen</a>, <a href="offene-daten/gesetze.csv">Gesetze</a>, <a href="offene-daten/personen.csv">Personen</a>, <a href="offene-daten/antwortverhalten_ressorts.csv">Antwortverhalten der Ministerien</a>, <a href="offene-daten/drehtuer.csv">Drehtür</a>. <a href="offene-daten/LIESMICH.txt">Erläuterung und Quellenangaben</a></p>
      ${TEST ? "" : `<p>Alle Rohdaten der App als JSON: <a href="daten/meta.json">daten/</a></p>`}` : `<p class="leise">Offene Daten gibt es nur in der öffentlichen Fassung.</p>`}
    <h3>Auf der eigenen Seite einbinden</h3>
    <p>Schulen, Lokalzeitungen und Blogs können die Suche „Deine Abgeordneten“ einbetten. <a href="widget.html" target="_blank" rel="noopener">Vorschau</a></p>
    <p>Ort voreinstellen: <code>?ort=Leipzig</code></p>
    <pre class="code" tabindex="0">${esc(`<iframe src="${new URL("widget.html", location.href).href}" title="Deine Abgeordneten" width="100%" height="380" style="border:0"></iframe>`)}</pre>
    <h2 id="begriffe">Begriffe</h2>
    <p class="leise">Gepunktet unterstrichene Wörter lassen sich antippen. Die Erklärungen sind von Hand geschrieben, nicht von einer KI.</p>
    <dl class="glossar">${Object.entries(GLOSSAR || {}).sort((a, b) => a[0].localeCompare(b[0], "de")).map(([b, e]) => `<dt>${esc(b)}</dt><dd>${esc(e.text)}</dd>`).join("")}</dl>
    <h2>Quellen</h2><div class="liste">${(m.quellen || []).map((q) => `<div class="zeile"><span>${esc(q.quellenangabe || q.name)}${q.lizenz ? `<br><span class="quelle">${esc(q.lizenz)}</span>` : ""}</span><span class="wert">${q.zuletzt ? datum(q.zuletzt) : ""}</span></div>`).join("")}</div>
    <p class="leise"><span>Datenstand:</span> ${datum(m.stand)} · <span>Profil:</span> ${esc(m.profil || "")} · <a href="daten/meta.json">daten/</a></p>
    <p class="leise">Fehler gefunden? Bitte mit Link auf die Seite melden.</p>`, "Methodik");
  if (location.hash.endsWith("#auswahl")) document.getElementById("auswahl")?.scrollIntoView();
}

// ---------- Impressum und Datenschutz (Angaben aus config/app.yaml → meta.json „app“) ----------
const fehltHinweis = (was) => `<p class="hinweis" role="note">Noch nicht ausgefüllt: ${esc(was)}. Vor einer Veröffentlichung in <code>config/app.yaml</code> eintragen.</p>`;
const deutschMassgeblich = () => (SPRACHE === "de" || SPRACHE === "einfach" ? "" : `<p class="hinweis">Diese Seite gibt es nur auf Deutsch; rechtlich maßgeblich ist die deutsche Fassung.</p>`);

async function impressum() {
  const m = await lade("meta.json");
  const i = (m.app || {}).impressum || {};
  const zeilen = (t) => esc(t).split(/,\s*/).join("<br>");
  seite(`
    <h1>Impressum</h1>
    ${deutschMassgeblich()}
    ${!i.name || !i.anschrift || !i.email ? fehltHinweis("Name, Anschrift und E-Mail") : ""}
    <h2>Angaben gemäß § 5 DDG</h2>
    <p>${esc(i.name || "…")}<br>${i.anschrift ? zeilen(i.anschrift) : "…"}</p>
    <h2>Kontakt</h2>
    <p>E-Mail: ${i.email ? `<a href="mailto:${esc(i.email)}">${esc(i.email)}</a>` : "…"}${i.telefon ? `<br>Telefon: ${esc(i.telefon)}` : ""}</p>
    <h2>Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2>
    <p>${i.verantwortlich_mstv ? zeilen(i.verantwortlich_mstv) : `${esc(i.name || "…")}, Anschrift wie oben`}</p>
    <h2>Automatisch erstellte Inhalte</h2>
    <p>Einordnungen, Zusammenfassungen, Titel von Nachrichten und Übersetzungen werden mit KI erstellt, durch feste Regeln geprüft und in der App gekennzeichnet (Art. 50 KI-Verordnung). Maßgeblich sind die jeweils verlinkten Quellen. Zitate stehen im Wortlaut der Quelle.</p>
    <h2>Fehler und Korrekturen</h2>
    <p>Hinweise auf Fehler bitte über die <a href="#/feedback?art=inhalt">Rückmeldung</a>. Korrekturen werden in der App sichtbar gemacht.</p>
    <p class="leise"><a href="#/datenschutz">Datenschutz</a> · <a href="#/methodik">Methodik</a></p>`, "Impressum");
}

async function datenschutz() {
  const m = await lade("meta.json");
  const a = m.app || {}, i = a.impressum || {}, d = a.datenschutz || {}, fb = a.feedback || {};
  const frist = d.rueckmeldung_loeschfrist_monate || 12;
  seite(`
    <h1>Datenschutz</h1>
    ${deutschMassgeblich()}
    ${!i.name || !d.hosting_anbieter || !d.aufsichtsbehoerde ? fehltHinweis("Verantwortliche/r, Hosting-Anbieter und Aufsichtsbehörde") : ""}
    <p>Kurz gesagt: keine Cookies, kein Tracking, keine Werbung, keine Inhalte von fremden Servern. Was du in der App einstellst, bleibt auf deinem Gerät.</p>
    <h2>Verantwortlich</h2>
    <p>${esc(i.name || "…")}${i.anschrift ? `, ${esc(i.anschrift)}` : ""}${i.email ? ` · <a href="mailto:${esc(i.email)}">${esc(i.email)}</a>` : ""}</p>
    <h2>Aufruf der App (Hosting)</h2>
    <p>Die App besteht aus festen Dateien, die ${d.hosting_anbieter ? esc(d.hosting_anbieter) : "…"} ausliefert. Beim Abruf verarbeitet der Anbieter technisch notwendige Daten wie IP-Adresse, Zeitpunkt, abgerufene Datei und Browserkennung in Server-Protokollen, um die Seite auszuliefern und vor Missbrauch zu schützen (Art. 6 Abs. 1 lit. f DSGVO). Auf diese Protokolle haben wir keinen Einfluss und werten sie nicht aus.${d.hosting_datenschutz_url ? ` Datenschutzhinweise des Anbieters: <a href="${esc(d.hosting_datenschutz_url)}" rel="noopener">${esc(d.hosting_datenschutz_url)}</a>.` : ""} Dasselbe gilt für den Abruf der RSS-Feeds durch deine Feed-App.</p>
    <h2>Speicherung auf deinem Gerät</h2>
    <p>Die App speichert im Browser (lokaler Speicher) nur, was du selbst einstellst: die gewählte Sprache und den Ort für „Meine Abgeordneten“ und den Lokalteil. Damit die App offline lesbar ist, legt sie außerdem die zuletzt geladenen Seiten und Daten im Browser-Cache ab. Nichts davon wird an uns übertragen. Du kannst es jederzeit in den Einstellungen deines Browsers löschen. Diese Speicherung ist für die von dir gewünschte Funktion erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG).</p>
    <h2>Rückmeldung</h2>
    <p>Wenn du eine Rückmeldung schickst, verarbeiten wir deinen Text, die Art der Rückmeldung, die betroffene Seite und – nur wenn du sie angibst – deine E-Mail-Adresse für Rückfragen. Bei technischen Fehlern kommen Browser, Bildschirmgröße und Datenstand hinzu. ${fb.endpunkt ? "Die Rückmeldung geht an unseren eigenen Server; dabei wird keine IP-Adresse zur Rückmeldung gespeichert." : fb.email ? "Die Rückmeldung wird mit deinem E-Mail-Programm verschickt; dabei gelten die Bedingungen deines E-Mail-Anbieters." : "Zurzeit kann der Text nur kopiert werden; es wird nichts übertragen."} Zweck ist, Fehler zu beheben und die App zu verbessern (Art. 6 Abs. 1 lit. f DSGVO). Wir löschen Rückmeldungen, sobald sie erledigt sind, spätestens nach ${esc(frist)} Monaten; gezählt wird danach nur noch, wie viele inhaltliche Fehler gemeldet und korrigiert wurden.</p>
    <h2>Vorlesen und Teilen</h2>
    <p>„Vorlesen“ nutzt die Sprachausgabe deines Browsers oder Betriebssystems, „Teilen“ dessen Teilen-Funktion. Je nach Gerät und Einstellung kann der Anbieter des Browsers oder Betriebssystems dabei den Text verarbeiten; die App selbst überträgt nichts.</p>
    <h2>Personen in den Inhalten</h2>
    <p>Die App zeigt Angaben über Abgeordnete, Regierungsmitglieder und andere Personen des öffentlichen Lebens in ihrer öffentlichen Rolle: Aussagen, Abstimmungen, Ämter, offengelegte Funktionen und Spenden. Sie stammen aus amtlichen und öffentlichen Quellen, die jeweils verlinkt sind, und dienen der Information der Öffentlichkeit über politisches Handeln (Art. 6 Abs. 1 lit. e und f, Art. 85 DSGVO). Personen ohne öffentliche Rolle, etwa frühere Mitarbeitende in Abgeordnetenbüros, erscheinen in der öffentlichen Fassung nicht mit Namen. Private Angaben werden nicht erfasst. Wer sich in der App falsch dargestellt sieht, kann sich über die Rückmeldung oder per E-Mail melden.</p>
    <h2>Deine Rechte</h2>
    <p>Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch (Art. 15–21 DSGVO). Wende dich dafür an die oben genannte Adresse. Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren${d.aufsichtsbehoerde ? `, zum Beispiel bei: ${esc(d.aufsichtsbehoerde)}` : ""}.</p>
    <p class="leise">${d.stand ? `Stand: ${datum(d.stand)} · ` : ""}<a href="#/impressum">Impressum</a></p>`, "Datenschutz");
}

const ARTEN = {
  bug: ["Technischer Fehler", "Etwas funktioniert nicht: Seite lädt nicht, Knopf reagiert nicht, Darstellung kaputt."],
  inhalt: ["Inhaltlicher Fehler", "Eine Angabe stimmt nicht: falsches Zitat, falsche Zuordnung, falsche Einordnung oder veralteter Stand."],
  vorschlag: ["Verbesserungsvorschlag", "Eine Idee, was fehlt oder besser sein könnte."],
};

async function rueckmeldung() {
  const meta = await lade("meta.json").catch(() => ({}));
  const fb = (meta.app || {}).feedback || {};
  const par = new URLSearchParams(location.hash.split("?")[1] || "");
  const vor = par.get("art"), vorText = par.get("text") || "";
  const art0 = ARTEN[vor] ? vor : "";
  seite(`
    <h1>Rückmeldung</h1>
    <p class="leise">Betrifft: <a href="${esc(vorherigeSeite)}">${esc(vorherigeSeite === "#/" ? "Startseite" : vorherigeSeite.replace("#/", ""))}</a></p>
    <form id="fb">
      <fieldset style="border:0;padding:0;margin:0"><legend class="leise">Worum geht es?</legend>
      ${Object.entries(ARTEN).map(([k, [t, e]]) => `<label class="wahl"><input type="radio" name="art" value="${k}" ${k === art0 ? "checked" : ""} required><b>${esc(t)}</b><br><span class="leise">${esc(e)}</span></label>`).join("")}
      </fieldset>
      <div class="feld"><label for="fbtext">Beschreibung</label>
        <textarea id="fbtext" name="text" required minlength="3" maxlength="4000" placeholder="Was ist dir aufgefallen? Bei inhaltlichen Fehlern hilft ein Link auf eine Quelle.">${esc(vorText)}</textarea></div>
      <div class="feld"><label for="fbkontakt">E-Mail für Rückfragen <span class="leise">(freiwillig)</span></label>
        <input type="email" id="fbkontakt" name="kontakt" autocomplete="email" maxlength="200"></div>
      <p class="leise" id="fbtechnik" hidden>Bei technischen Fehlern werden Browser, Bildschirmgröße und Datenstand mitgeschickt, sonst nichts.</p>
      <button class="knopf" type="submit">${fb.endpunkt ? "Absenden" : fb.email ? "Im E-Mail-Programm öffnen" : "Text erstellen"}</button>
    </form>
    <div id="fbantwort" role="status"></div>
    <p class="leise" style="margin-top:20px">Wir speichern keine IP-Adressen. Gemeldete inhaltliche Fehler und ihre Korrektur werden offen gezählt.</p>`, "Rückmeldung");
  const f = document.getElementById("fb");
  const zeigeTechnik = () => { document.getElementById("fbtechnik").hidden = f.art.value !== "bug"; };
  f.addEventListener("change", zeigeTechnik); zeigeTechnik();
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const daten = { art: f.art.value, text: f.text.value.trim(), seite: vorherigeSeite, kontakt: f.kontakt.value.trim() || null,
      technik: f.art.value === "bug" ? { browser: navigator.userAgent, bildschirm: `${screen.width}x${screen.height}`, datenstand: meta.stand || null } : null };
    const box = document.getElementById("fbantwort");
    const text = `${ARTEN[daten.art][0]}\nSeite: ${new URL(daten.seite, location.href).href}\n\n${daten.text}` +
      (daten.technik ? `\n\n---\nBrowser: ${daten.technik.browser}\nBildschirm: ${daten.technik.bildschirm}\nDatenstand: ${daten.technik.datenstand}` : "");
    if (fb.endpunkt) {
      try {
        const r = await fetch(fb.endpunkt, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(daten) });
        if (!r.ok) throw new Error("HTTP " + r.status);
        f.hidden = true; box.innerHTML = `<p class="hinweis">Danke! Deine Rückmeldung ist angekommen.</p><p><a href="${esc(vorherigeSeite)}">Zurück</a></p>`;
        return;
      } catch (err) { box.innerHTML = `<p class="hinweis">Senden hat nicht geklappt (${esc(err.message)}). Du kannst den Text unten kopieren.</p>`; }
    }
    if (fb.email && !fb.endpunkt) {
      location.href = `mailto:${encodeURIComponent(fb.email)}?subject=${encodeURIComponent("[Faktenlage] " + ARTEN[daten.art][0])}&body=${encodeURIComponent(text)}`;
      return;
    }
    box.innerHTML += `<div class="feld"><label for="fbkopie">Text zum Kopieren</label><textarea id="fbkopie" readonly>${esc(text)}</textarea></div>`;
    document.getElementById("fbkopie").select();
  });
}

// ---------- Router ----------
const ROUTEN = [
  [/^#?\/?$/, heute, "heute"],
  [/^#\/geschichte\/(\d+)/, geschichte, "heute"],
  [/^#\/ressort\/([a-z]+)/, ressort, "heute"],
  [/^#\/lokal/, lokalteil, "heute"],
  [/^#\/woche\/(\d{4}-W\d{2})/, woche, "heute"],
  [/^#\/woche$/, () => woche(), "heute"],
  [/^#\/abgeordnete/, abgeordnete, "meins"],
  [/^#\/wahlkreis\/(\d+)/, wahlkreis, "meins"],
  [/^#\/person\/(\d+)/, person, "meins"],
  [/^#\/meins/, meins, "meins"],
  [/^#\/vergleich/, vergleich, "meins"],
  [/^#\/suche/, suche, null],
  [/^#\/kalender/, kalender, "kalender"],
  [/^#\/zusagen/, zusagen, "themen"],
  [/^#\/zusage\/(\d+)/, zusage, "themen"],
  [/^#\/themen/, themen, "themen"],
  [/^#\/hinschauen/, hinschauenSeite, "themen"],
  [/^#\/thema\/([a-z_]+)/, thema, "themen"],
  [/^#\/faktencheck/, faktencheck, "themen"],
  [/^#\/aussage\/(\d+)/, aussage, "themen"],
  [/^#\/gesetz\/(\d+)/, gesetz, "kalender"],
  [/^#\/methodik/, methodik, null],
  [/^#\/impressum/, impressum, null],
  [/^#\/datenschutz/, datenschutz, null],
  [/^#\/feedback/, rueckmeldung, null],
];

let vorherigeSeite = "#/";
async function route() {
  await testPruefen();
  if (TEST && !TEST_KEY) { anmeldung(); return; }
  if (UEB === null) await uebLaden();
  if (GLOSSAR === null) await glossarLaden();
  const h = location.hash || "#/";
  if (!h.startsWith("#/feedback")) vorherigeSeite = h;
  for (const [re, fn, tab] of ROUTEN) {
    const m = h.match(re);
    if (m) {
      document.querySelectorAll(".tabs a").forEach((a) => (a.dataset.tab === tab ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
      try { await fn(m[1]); } catch (e) { fehler(e); }
      return;
    }
  }
  fehler(new Error("Seite unbekannt"));
}

// ---------- Testfassung: offene Daten (CSV) verschlüsselt ausgeliefert → im Browser entschlüsseln und speichern ----------
document.addEventListener("click", async (e) => {
  const a = e.target.closest('a[href^="offene-daten/"]');
  if (!a || !TEST || !TEST_KEY) return;
  e.preventDefault();
  try {
    const r = await fetch(a.getAttribute("href"));
    if (!r.ok) throw new Error(r.status);
    const klar = await entschluesseln(await r.arrayBuffer());
    const typ = a.getAttribute("href").endsWith(".csv") ? "text/csv;charset=utf-8" : "text/plain;charset=utf-8";
    const url = URL.createObjectURL(new Blob([klar], { type: typ }));
    const dl = Object.assign(document.createElement("a"), { href: url, download: a.getAttribute("href").split("/").pop() });
    document.body.append(dl); dl.click(); dl.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch { a.textContent += " (Fehler beim Laden)"; }
});

// ---------- Teilen, Vorlesen ----------
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-teilen]");
  if (!b) return;
  const url = TEST ? new URL(`#/${b.dataset.teilen}`, location.href.split("#")[0]).href  // Test: ohne Vorschauseiten
    : new URL(`teilen/${b.dataset.teilen.replace("/", "-")}.html`, location.href.split("#")[0]).href;
  if (navigator.share) {
    try { await navigator.share({ title: b.dataset.titel, url }); } catch { /* abgebrochen */ }
  } else {
    await navigator.clipboard?.writeText(url);
    b.textContent = "Link kopiert";
  }
});

function stopVorlesen() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  document.getElementById("vorlesen")?.setAttribute("aria-pressed", "false");
}
document.getElementById("vorlesen")?.addEventListener("click", (e) => {
  const b = e.currentTarget;
  if (!("speechSynthesis" in window)) { b.textContent = "Nicht verfügbar"; return; }
  if (b.getAttribute("aria-pressed") === "true") { stopVorlesen(); return; }
  const u = new SpeechSynthesisUtterance($main().innerText.replace(/\s+/g, " "));
  u.lang = LOC();
  u.onend = stopVorlesen;
  speechSynthesis.speak(u);
  b.setAttribute("aria-pressed", "true");
});

const sprachWahl = document.getElementById("sprache");
if (sprachWahl) {
  sprachWahl.value = SPRACHE;
  sprachWahl.addEventListener("change", async () => {
    SPRACHE = sprachWahl.value;
    try { localStorage.setItem(SPRACH_KEY, SPRACHE); } catch { /* privater Modus */ }
    await uebLaden();
    route();
  });
}

window.addEventListener("hashchange", route);
window.addEventListener("DOMContentLoaded", route);
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});

// ---------- Einstellungsblatt und Darstellung (hell / dunkel / automatisch), nur auf dem Gerät gespeichert ----------
const DARST_KEY = "faktenlage.darstellung";
const menue = document.getElementById("menue");
document.getElementById("menue-knopf")?.addEventListener("click", () => menue?.showModal());
menue?.addEventListener("click", (e) => {
  if (e.target === menue || e.target.closest("a, #vorlesen")) menue.close();  // Klick daneben, Link oder Vorlesen schließt
});
function darstellungSetzen(w) {
  if (w === "hell" || w === "dunkel") document.documentElement.dataset.theme = w;
  else delete document.documentElement.dataset.theme;
  const dunkel = w === "dunkel" || (w !== "hell" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", dunkel ? "#0c0d12" : "#f4f4f1"));
}
{
  let w = "system";
  try { w = localStorage.getItem(DARST_KEY) || "system"; } catch { /* privater Modus */ }
  const r = document.querySelector(`input[name="darstellung"][value="${w}"]`);
  if (r) r.checked = true;
  if (w !== "system") darstellungSetzen(w);
  document.querySelectorAll('input[name="darstellung"]').forEach((x) => x.addEventListener("change", () => {
    try { x.value === "system" ? localStorage.removeItem(DARST_KEY) : localStorage.setItem(DARST_KEY, x.value); } catch { /* privater Modus */ }
    darstellungSetzen(x.value);
  }));
}

// ---------- Folgen: Themen, Personen, Gesetze markieren – nur auf diesem Gerät gespeichert ----------
const FOLGEN_KEY = "faktenlage.gefolgt";
const gefolgt = () => { try { return JSON.parse(localStorage.getItem(FOLGEN_KEY) || "{}"); } catch { return {}; } };
const gefolgtSpeichern = (g) => { try { localStorage.setItem(FOLGEN_KEY, JSON.stringify(g)); } catch { /* privater Modus */ } };
const FOLGEN_PFAD = { thema: (id) => `themen/${id}.json`, person: (id) => `personen/${id}.json`, gesetz: (id) => `gesetze/${id}.json` };
const FOLGEN_LINK = { thema: (id) => `#/thema/${id}`, person: (id) => `#/person/${id}`, gesetz: (id) => `#/gesetz/${id}` };
const FOLGEN_ART = { thema: "Thema", person: "Person", gesetz: "Gesetz" };

function folgenKnopf(art, id, name) {
  const an = !!gefolgt()[`${art}:${id}`];
  return `<button type="button" class="folgen${an ? " an" : ""}" data-folgen="${art}:${esc(id)}" data-name="${esc(name)}" aria-pressed="${an}">
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>
    <span>${an ? "Gefolgt" : "Folgen"}</span></button>`;
}
// Seite gesehen: Zeitpunkt merken, damit „Neu seit deinem letzten Besuch“ stimmt
function gesehen(art, id) {
  const g = gefolgt(), k = `${art}:${id}`;
  if (g[k]) { g[k].gesehen = new Date().toISOString(); gefolgtSpeichern(g); }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-folgen]");
  if (!b) return;
  const g = gefolgt(), k = b.dataset.folgen;
  if (g[k]) delete g[k];
  else { const [art, ...id] = k.split(":"); g[k] = { art, id: id.join(":"), name: b.dataset.name, gesehen: new Date().toISOString() }; }
  gefolgtSpeichern(g);
  const an = !!g[k];
  b.classList.toggle("an", an); b.setAttribute("aria-pressed", an);
  b.querySelector("span").textContent = T(an ? "Gefolgt" : "Folgen");
});

// Neues zu einem gefolgten Eintrag: alle datierten Einträge der Seite, jünger als der letzte Besuch
function neuesIn(d, seit) {
  const out = [];
  const add = (xs, typ, f) => (xs || []).forEach((x) => { const z = x.zeit || x.datum; if (z && z > seit) out.push({ typ, zeit: z, ...f(x) }); });
  add(d.aussagen, "Aussage", (x) => ({ text: `${x.person ? x.person + ": " : ""}${kurz(x.wortlaut, 110)}`, link: `#/aussage/${x.id}` }));
  add(d.nachrichten, "Nachricht", (x) => ({ text: x.titel, link: `#/geschichte/${x.id}`, ueb: true }));
  add(d.abstimmungen, "Abstimmung", (x) => ({ text: x.titel, link: x.dip_id ? `#/gesetz/${x.dip_id}` : "" }));
  add((d.gesetze || {}).auf_dem_weg, "Gesetz", (x) => ({ text: `${x.titel} – ${x.stand}`, link: `#/gesetz/${x.dip_id}` }));
  add(d.verlauf, "Schritt", (x) => ({ text: [x.organ, x.schritt, x.beschluss].filter(Boolean).join(" · "), link: "" }));
  return out.sort((a, b) => b.zeit.localeCompare(a.zeit));
}
async function neuesZuGefolgten() {
  const g = Object.entries(gefolgt());
  return Promise.all(g.map(async ([k, f]) => {
    const d = await lade(FOLGEN_PFAD[f.art](f.id)).catch(() => null);
    return { k, ...f, link: FOLGEN_LINK[f.art](f.id), neu: d ? neuesIn(d, f.gesehen || "") : [] };
  }));
}

// ---------- Eine Suche für alles ----------
let SUCHE = null;
const SUCHE_ARTEN = [["thema", "Themen", (k) => `#/thema/${k}`], ["person", "Personen", (k) => `#/person/${k}`],
  ["gesetz", "Gesetze", (k) => `#/gesetz/${k}`], ["zusage", "Zusagen", (k) => `#/zusage/${k}`], ["geschichte", "Nachrichten", (k) => `#/geschichte/${k}`]];
const normal = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss");

function sucheTreffer(q) {
  const woerter = normal(q).split(/\s+/).filter(Boolean);
  if (!woerter.length) return [];
  const out = [];
  for (const [art, key, name, zusatz] of SUCHE) {
    const n = normal(name);
    if (!woerter.every((w) => n.includes(w) || normal(zusatz).includes(w))) continue;
    // Rang: Treffer am Wortanfang und kurze Namen zuerst
    const rang = (n.startsWith(woerter[0]) ? 0 : new RegExp(`\\b${woerter[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(n) ? 1 : 2) + n.length / 400;
    out.push({ art, key, name, zusatz, rang });
  }
  return out.sort((a, b) => a.rang - b.rang);
}

async function suche() {
  const q = new URLSearchParams(location.hash.split("?")[1] || "").get("q") || "";
  seite(`
    <h1>Suchen</h1>
    <form class="suche gross" role="search" aria-label="Alles durchsuchen" id="allesuche">
      <input id="aq" type="search" placeholder="Person, Thema, Gesetz, Zusage …" aria-label="Suchbegriff" value="${esc(q)}" autocomplete="off" enterkeyhint="search">
    </form>
    <div id="aergebnis"><p class="leise">Zum Beispiel: <a href="#/suche?q=Rente">Rente</a> · <a href="#/suche?q=Merz">Merz</a> · <a href="#/suche?q=Wehrdienst">Wehrdienst</a> · <a href="#/suche?q=Kindergeld">Kindergeld</a></p></div>`, "Suchen");
  const feld = document.getElementById("aq");
  feld.focus();
  SUCHE = SUCHE || await lade("suche.json").catch(() => []);
  const zeigen = () => {
    const v = feld.value.trim();
    history.replaceState(null, "", v ? `#/suche?q=${encodeURIComponent(v)}` : "#/suche");
    if (v.length < 2) return;
    const t = sucheTreffer(v);
    const box = document.getElementById("aergebnis");
    if (!t.length) { box.innerHTML = `<p class="leer">Nichts gefunden.</p>`; return; }
    box.innerHTML = SUCHE_ARTEN.map(([art, titel, link]) => {
      const xs = t.filter((x) => x.art === art);
      if (!xs.length) return "";
      return `<h2 class="trenner">${esc(titel)} <span class="zahl">${zahl(xs.length)}</span></h2><div class="liste">${xs.slice(0, art === "thema" ? 6 : 5).map((x) => `
        <a class="zeile" href="${link(x.key)}"><span>${art === "geschichte" || art === "zusage" ? tx(x.name) : esc(x.name)}</span><span class="wert">${
          art === "zusage" ? status(x.zusatz) : art === "geschichte" ? datum(x.zusatz) : esc(x.zusatz)}</span></a>`).join("")}</div>${
        xs.length > 5 && art !== "thema" ? `<details><summary>Alle ${zahl(xs.length)} ${esc(titel)}</summary><div class="liste">${xs.slice(5, 60).map((x) => `
          <a class="zeile" href="${link(x.key)}"><span>${esc(x.name)}</span></a>`).join("")}</div></details>` : ""}`;
    }).join("");
  };
  feld.addEventListener("input", zeigen);
  document.getElementById("allesuche").addEventListener("submit", (e) => { e.preventDefault(); feld.blur(); });
  if (q) zeigen();
}

// ---------- Kalender: Was ändert sich wann? ----------
let EINFACH = null;  // Einfache Sprache für Kurztexte im Kalender, auch wenn sonst Deutsch gewählt ist
async function kalender() {
  const [k, ein] = await Promise.all([lade("kalender.json"), EINFACH ?? lade("uebersetzungen/einfach.json").catch(() => ({}))]);
  EINFACH = ein;
  const heute = k.heute;
  const tageBis = (d) => Math.round((new Date(d) - new Date(heute)) / 864e5);
  const wann = (d) => { const n = tageBis(d); return n === 0 ? "heute" : n === 1 ? "morgen" : n > 0 && n < 7 ? `in ${n} Tagen` : ""; };
  const kurztext = (x) => {
    if (!x.kurz) return "";
    const e = SPRACHE === "de" ? EINFACH[x.kurz.trim()] : null;
    return e ? `<p class="zf">${esc(e)}</p>` : `<p class="zf">${tx(x.kurz)}</p>`;
  };
  // nach Tag gruppieren
  const gruppe = (xs) => {
    const m = new Map();
    for (const x of xs) { if (!m.has(x.datum)) m.set(x.datum, []); m.get(x.datum).push(x); }
    return [...m.entries()];
  };
  const tagesKarte = ([d, xs]) => `
    <section class="tag">
      <div class="tag-kopf"><span class="tag-datum"><b>${new Date(d).toLocaleDateString(LOC(), { day: "numeric" })}</b>${
        new Date(d).toLocaleDateString(LOC(), { month: "short" })}</span><span class="leise">${
        new Date(d).toLocaleDateString(LOC(), { weekday: "long" })}, ${new Date(d).getFullYear()}${wann(d) ? ` · <b>${esc(wann(d))}</b>` : ""}</span></div>
      ${xs.map((x) => `<a class="karte kompakt" href="#/gesetz/${x.dip_id}">
        <h3 class="karten-titel">${esc(x.titel)}</h3>${x.teil ? `<p class="quelle">Teilweise: ${esc(x.teil)}</p>` : ""}${kurztext(x)}</a>`).join("")}
    </section>`;
  const sw = k.sitzungswochen || [];
  const swText = (w) => `${new Date(w.beginn).toLocaleDateString(LOC(), { day: "numeric", month: "short" })} – ${datum(w.ende)}`;
  const bald = k.bald || [];
  const naechste = bald.filter((x) => tageBis(x.datum) <= 120);
  seite(`
    <h1>Kalender</h1>
    <p class="leise">Wann Gesetze in Kraft treten und was im Bundestag als Nächstes ansteht. Amtliche Daten aus DIP und dem Sitzungskalender.</p>
    ${sw.length ? `<div class="karte band"><div><p class="trenner" style="margin:0">${sw[0].laeuft ? "Jetzt" : "Nächste Sitzungswoche"}</p>
      <p class="band-wert">${sw[0].laeuft ? "Sitzungswoche im Bundestag" : esc(swText(sw[0]))}</p>
      <p class="leise">${sw[0].laeuft ? esc(swText(sw[0])) + (sw[1] ? ` · danach ${esc(swText(sw[1]))}` : "") : "Dann berät und beschließt der Bundestag im Plenum."}</p></div></div>` : ""}
    ${(k.anstehend?.abstimmung || []).length ? `<h2>Abstimmung steht an</h2>
      <p class="leise">Der Ausschuss hat seine Empfehlung abgegeben – als Nächstes stimmt der Bundestag ab.</p>
      ${mehr(k.anstehend.abstimmung, 5, (x) => `<a class="zeile" href="#/gesetz/${x.dip_id}"><span>${esc(x.titel)}</span></a>`)}` : ""}
    <h2>Tritt in Kraft</h2>
    ${naechste.length ? gruppe(naechste).map(tagesKarte).join("") : `<p class="leer">In den nächsten Monaten ist nichts verzeichnet.</p>`}
    ${bald.length > naechste.length ? `<details><summary>Später (${zahl(bald.length - naechste.length)})</summary>${gruppe(bald.filter((x) => !naechste.includes(x))).map(tagesKarte).join("")}</details>` : ""}
    ${(k.anstehend?.bundesrat || []).length ? `<h2>Beim Bundesrat oder vor der Verkündung</h2>
      <p class="leise">Vom Bundestag beschlossen; es fehlen Bundesrat, Unterschrift oder Verkündung.</p>
      ${mehr(k.anstehend.bundesrat, 5, (x) => `<a class="zeile" href="#/gesetz/${x.dip_id}"><span>${esc(x.titel)}</span><span class="wert">${esc(x.stand)}</span></a>`)}` : ""}
    ${(k.kuerzlich || []).length ? `<h2>Kürzlich in Kraft getreten</h2>
      ${mehr(k.kuerzlich, 5, (x) => `<a class="zeile" href="#/gesetz/${x.dip_id}"><span>${esc(x.titel)}</span><span class="wert">${datum(x.datum)}</span></a>`)}` : ""}
    <p class="leise" style="margin-top:24px">Kurztexte in Einfacher Sprache: ${kiBadge} aus dem amtlichen Kurzinhalt, mit festen Regeln geprüft. Antippen zeigt das Gesetz mit Quelle.</p>`, "Kalender");
}

// ---------- Meins: mein Wahlkreis, was ich verfolge ----------
async function meins() {
  const ort = ortHolen();
  const g = await neuesZuGefolgten();
  let wk = "";
  if (ort?.wahlkreis_nr) {
    const w = await lade(`wahlkreise/${ort.wahlkreis_nr}.json`).catch(() => null);
    if (w) wk = `<div class="liste">${abgeordneteZeilen(w)}</div><p class="leise">Wahlkreis ${w.wahlkreis_nr}: ${esc(w.wahlkreis)} · <a href="#/abgeordnete?q=${encodeURIComponent(ort.name)}">Details</a> · <a href="#/abgeordnete">Ort ändern</a></p>`;
  }
  seite(`
    <h1>Meins</h1>
    <h2>Mein Wahlkreis${ort?.name ? `: ${esc(ort.name)}` : ""}</h2>
    ${wk || `<form class="suche" role="search" aria-label="Wohnort" id="meinort">
      <input id="mo" placeholder="Ort oder Postleitzahl" aria-label="Ort oder Postleitzahl" inputmode="search" autocomplete="address-level2">
      <button class="knopf">Übernehmen</button></form>
      <p class="leise">Du siehst dann, wer dich im Bundestag vertritt. Der Ort bleibt nur auf diesem Gerät.</p>`}
    <h2>Ich folge</h2>
    ${g.length ? `<div class="liste">${g.map((f) => `<a class="zeile" href="${f.link}"><span>${esc(f.name)}<br><span class="quelle">${esc(T(FOLGEN_ART[f.art]))}</span></span><span class="wert">${
      f.neu.length ? `<span class="neu-zahl">${zahl(f.neu.length)} neu</span>` : ""}</span></a>`).join("")}</div>`
      : `<p class="leer">Noch nichts. Auf Seiten zu Themen, Personen und Gesetzen gibt es den Knopf „Folgen“. Neues dazu erscheint dann hier und auf der Titelseite.</p>`}
    <p class="leise">Gespeichert nur auf diesem Gerät, ohne Konto.</p>
    <div class="kacheln">
      <a class="kachel" href="#/vergleich"><span class="kachel-titel">Vergleichen</span><span class="leise">Zwei Fraktionen oder zwei Abgeordnete nebeneinander</span></a>
    </div>`, "Meins");
  document.getElementById("meinort")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const o = await ortFinden(document.getElementById("mo").value.trim());
    if (o) { ortMerken(o); meins(); } else document.getElementById("mo").setCustomValidity("Ort nicht gefunden"), document.getElementById("mo").reportValidity();
  });
}

// Titelseite: kompakter Block „Neu bei dem, dem du folgst“
async function fuerDich() {
  const g = (await neuesZuGefolgten()).filter((f) => f.neu.length);
  if (!g.length) return "";
  return `<h2>Neu bei dem, dem du folgst</h2><div class="liste">${g.slice(0, 5).map((f) => `
    <a class="zeile" href="${f.link}"><span>${esc(f.name)}<br><span class="quelle">${f.neu[0].ueb ? tx(f.neu[0].text) : esc(kurz(f.neu[0].text, 90))}</span></span><span class="wert"><span class="neu-zahl">${zahl(f.neu.length)} neu</span></span></a>`).join("")}</div>`;
}

// ---------- Vergleichen: zwei Fraktionen oder zwei Abgeordnete ----------
const FRAKTION_NAME = { "BÜ90/GR": "Grüne", "CDU/CSU": "CDU/CSU", "SPD": "SPD", "AfD": "AfD", "Die Linke": "Die Linke", "Fraktionslos": "Fraktionslos" };
const STIMME_WORT = { ja: "Ja", nein: "Nein", enthaltung: "Enthaltung", gespalten: "uneinheitlich", "keine Stimmen": "–" };
async function vergleich() {
  const par = new URLSearchParams(location.hash.split("?")[1] || "");
  const art = par.get("art") || (par.get("a") ? "personen" : "fraktionen");
  const [abst, pers] = await Promise.all([lade("abstimmungen.json"), lade("personen.json")]);
  const fr = [...new Set(abst.flatMap((x) => Object.keys(x.mehrheit)))].filter((f) => f !== "Fraktionslos").sort();
  const nameVon = (id) => pers.find((p) => String(p.id) === String(id))?.name || "";
  seite(`
    <p class="leise"><a href="#/meins">Meins</a></p>
    <h1>Vergleichen</h1>
    <div class="segment-leiste" role="tablist">
      <a href="#/vergleich?art=fraktionen" role="tab" aria-selected="${art === "fraktionen"}">Fraktionen</a>
      <a href="#/vergleich?art=personen" role="tab" aria-selected="${art === "personen"}">Abgeordnete</a></div>
    <form id="vgl" class="vergleich-form">
      ${art === "fraktionen" ? [["a", fr[0]], ["b", fr[1]]].map(([k, d]) => `<label><span class="sr-only">Fraktion ${k.toUpperCase()}</span>
        <select name="${k}">${fr.map((f) => `<option value="${esc(f)}"${(par.get(k) || d) === f ? " selected" : ""}>${esc(FRAKTION_NAME[f] || f)}</option>`).join("")}</select></label>`).join("<span class=\"vs\">und</span>")
      : `<datalist id="pliste">${pers.map((p) => `<option value="${esc(p.name)}">`).join("")}</datalist>
        ${["a", "b"].map((k) => `<label><span class="sr-only">Person ${k.toUpperCase()}</span><input name="${k}" list="pliste" placeholder="Name" value="${esc(nameVon(par.get(k)))}" autocomplete="off"></label>`).join("<span class=\"vs\">und</span>")}`}
      <button class="knopf">Vergleichen</button></form>
    <div id="vgl-ergebnis"></div>`, "Vergleichen");
  document.getElementById("vgl").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    let a = f.get("a"), b = f.get("b");
    if (art === "personen") { a = pers.find((p) => p.name === a)?.id; b = pers.find((p) => p.name === b)?.id; if (!a || !b) return; }
    location.hash = `#/vergleich?art=${art}&a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`;
  });
  const a = par.get("a"), b = par.get("b"), box = document.getElementById("vgl-ergebnis");
  if (!a || !b) return;
  if (art === "fraktionen") {
    const beide = abst.filter((x) => ["ja", "nein", "enthaltung"].includes(x.mehrheit[a]) && ["ja", "nein", "enthaltung"].includes(x.mehrheit[b]));
    const gleich = beide.filter((x) => x.mehrheit[a] === x.mehrheit[b]);
    const anders = beide.filter((x) => x.mehrheit[a] !== x.mehrheit[b]);
    box.innerHTML = vergleichKopf(FRAKTION_NAME[a] || a, FRAKTION_NAME[b] || b, gleich.length, beide.length, "Mehrheit der Fraktion")
      + vergleichListe(anders, (x) => [x.mehrheit[a], x.mehrheit[b]], FRAKTION_NAME[a] || a, FRAKTION_NAME[b] || b);
  } else {
    const [pa, pb, ti] = await Promise.all([lade(`personen/${a}.json`), lade(`personen/${b}.json`), lade("themen/index.json").catch(() => [])]);
    const tn = {}; for (const o of ti) for (const u of o.themen || []) tn[u.schluessel] = u.name;
    const mb = new Map((pb.abstimmungen || []).map((x) => [x.id, x]));
    const beide = (pa.abstimmungen || []).filter((x) => mb.has(x.id) && ["ja", "nein", "enthaltung"].includes(x.stimme) && ["ja", "nein", "enthaltung"].includes(mb.get(x.id).stimme));
    const gleich = beide.filter((x) => x.stimme === mb.get(x.id).stimme);
    const anders = beide.filter((x) => x.stimme !== mb.get(x.id).stimme);
    const themen = (p) => new Map((p.themen || []).map((t) => [t.thema || t.schluessel, t]));
    const ta = themen(pa), tb = themen(pb);
    const gemeinsam = [...ta.keys()].filter((k) => tb.has(k));
    box.innerHTML = vergleichKopf(pa.name, pb.name, gleich.length, beide.length, "eigene Stimme")
      + vergleichListe(anders, (x) => [x.stimme, mb.get(x.id).stimme], pa.name, pb.name)
      + (gemeinsam.length ? `<h2>Gemeinsame Themen</h2><p class="leise">Beide haben sich im Bundestag dazu geäußert.</p><p>${gemeinsam.map((k) => `<a class="etikett" href="#/thema/${esc(k)}">${esc(T(tn[k] || k))}</a>`).join(" ")}</p>` : "");
  }
}
function vergleichKopf(na, nb, gleich, n, was) {
  return `<div class="karte band"><div><p class="trenner" style="margin:0">Namentliche Abstimmungen, ${esc(was)}</p>
    <p class="band-wert">gleich bei ${zahl(gleich)} von ${zahl(n)}</p>
    <div class="balken" aria-hidden="true"><span class="b-gut" style="width:${n ? (100 * gleich) / n : 0}%"></span><span class="b-neutral" style="width:${n ? (100 * (n - gleich)) / n : 0}%"></span></div>
    <p class="leise">${esc(na)} und ${esc(nb)} · nur Abstimmungen, bei denen beide mit Ja, Nein oder Enthaltung gestimmt haben</p></div></div>`;
}
function vergleichListe(xs, stimmen, na, nb) {
  if (!xs.length) return `<p class="leer">Keine unterschiedlichen Stimmen.</p>`;
  return `<h2>Unterschiedlich gestimmt (${zahl(xs.length)})</h2>${mehr(xs, 6, (x) => { const [sa, sb] = stimmen(x); return `
    <a class="zeile" href="${x.dip_id ? `#/gesetz/${x.dip_id}` : "#/kalender"}"><span>${esc(x.titel.replace(/^\d{2}\.\d{2}\.\d+:\s*/, ""))}<br>
      <span class="quelle">${esc(na)}: ${esc(STIMME_WORT[sa] || sa)} · ${esc(nb)}: ${esc(STIMME_WORT[sb] || sb)}</span></span><span class="wert">${datum(x.datum)}</span></a>`; })}`;
}

// ---------- Zahlen greifbar: große Euro-Beträge pro Kopf und als Anteil am Bundeshaushalt (rein rechnerisch) ----------
let BEZUG = null;
const BETRAG_RE = /(\d{1,3}(?:[.\s ]\d{3})*(?:,\d+)?|\d+(?:,\d+)?)\s*(Mrd\.?|Milliarden|Mio\.?|Millionen)\s*(?:Euro|€|EUR)/g;
function betragWert(zahlText, einheit) {
  const n = parseFloat(zahlText.replace(/[.\s ]/g, "").replace(",", "."));
  return n * (/^Mrd|^Milliarden/.test(einheit) ? 1e9 : 1e6);
}
function betragErklaerung(eur) {
  if (!BEZUG?.einwohner) return "";
  const jahre = Object.keys(BEZUG.haushalt || {}).sort();
  const j = jahre.includes(String(new Date().getFullYear())) ? String(new Date().getFullYear()) : jahre[jahre.length - 1];
  const h = j ? BEZUG.haushalt[j].ausgaben_eur : 0;
  const proKopf = eur / BEZUG.einwohner;
  const f = (x, d = 0) => x.toLocaleString(LOC(), { maximumFractionDigits: d, minimumFractionDigits: 0 });
  return `≈ ${proKopf >= 10 ? f(Math.round(proKopf)) : f(proKopf, 2)} € pro Einwohner`
    + (h ? ` · ≈ ${f((100 * eur) / h, (100 * eur) / h < 1 ? 2 : 1)} % der Ausgaben des Bundeshaushalts ${j} (${f(h / 1e9)} Mrd. €)` : "")
    + `. Rein rechnerisch; Einwohner: ${f(BEZUG.einwohner)} (Destatis, ${datum(BEZUG.stichtag)}).`;
}
async function betraegeMarkieren(root) {
  if (!root || SPRACHE !== "de" && SPRACHE !== "einfach") return;
  if (BEZUG === null) BEZUG = (await lade("meta.json").catch(() => ({}))).bezugsgroessen || {};
  if (!BEZUG.einwohner) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => n.parentElement?.closest("a, button, script, style, textarea, .betrag-text, .ueb[lang]") ? NodeFilter.FILTER_REJECT
      : BETRAG_RE.test(n.nodeValue) ? (BETRAG_RE.lastIndex = 0, NodeFilter.FILTER_ACCEPT) : NodeFilter.FILTER_REJECT,
  });
  const knoten = []; for (let n = w.nextNode(); n; n = w.nextNode()) knoten.push(n);
  for (const n of knoten) {
    const frag = document.createDocumentFragment();
    let rest = n.nodeValue, m, letzte = 0;
    BETRAG_RE.lastIndex = 0;
    while ((m = BETRAG_RE.exec(n.nodeValue))) {
      const eur = betragWert(m[1], m[2]);
      if (eur < 1e8) continue;  // erst ab 100 Mio. €
      frag.append(n.nodeValue.slice(letzte, m.index));
      const b = Object.assign(document.createElement("button"), { type: "button", className: "betrag", textContent: m[0] });
      b.setAttribute("aria-expanded", "false");
      b.dataset.erkl = betragErklaerung(eur);
      frag.append(b);
      letzte = m.index + m[0].length;
    }
    if (!letzte) continue;
    frag.append(n.nodeValue.slice(letzte));
    n.replaceWith(frag);
    rest = null;
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button.betrag");
  if (!b) return;
  const offen = b.getAttribute("aria-expanded") === "true";
  b.setAttribute("aria-expanded", String(!offen));
  if (offen) { b.nextElementSibling?.classList.contains("betrag-text") && b.nextElementSibling.remove(); return; }
  b.insertAdjacentHTML("afterend", `<span class="begriff-text betrag-text" role="note">${esc(b.dataset.erkl)}</span>`);
});

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-kopieren]");
  if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.kopieren); b.textContent = T("Kopiert"); } catch { /* nicht erlaubt */ }
});
