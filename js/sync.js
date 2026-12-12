'use strict';

/* ==========================================================================
   Import des pas / calories depuis Raccourcis iOS, Tasker, etc.
   Deux entrées possibles :
     1) Lien :            index.html?steps=8234          (ou &kcal=320)
     2) Presse-papiers :  steps=8234   ou   {"steps":8234}
   La valeur reçue est le TOTAL de la journée : une nouvelle synchro remplace
   la précédente (pas de doublon).
   ========================================================================== */

function parseSyncPayload(text) {
    if (!text) return null;
    let src = String(text).trim().replace(/^antomani:/i, '');
    let steps = 0, kcal = 0;
    try {
        if (src.startsWith('{')) {
            const o = JSON.parse(src);
            steps = toNum(o.steps);
            kcal = toNum(o.kcal ?? o.calories);
        } else {
            const p = new URLSearchParams(src.replace(/[;\n,]+/g, '&').replace(/^\?/, ''));
            steps = toNum(p.get('steps'));
            kcal = toNum(p.get('kcal') ?? p.get('calories'));
        }
    } catch { return null; }
    steps = Math.round(steps); kcal = Math.round(kcal);
    // Garde-fous : valeurs plausibles pour une journée
    if (steps < 0 || steps > 200000 || kcal < 0 || kcal > 20000) return null;
    if (!steps && !kcal) return null;
    return { steps, kcal };
}

function upsertSyncedActivity(type, value) {
    if (!value) return;
    const existing = activities.find(a => a.type === type && a.source === 'sync');
    if (existing) {
        existing.value = value;
        existing.time = timeNow();
    } else {
        activities.push({ type, value, points: 0, time: timeNow(), source: 'sync' });
    }
}

function applyHealthSync({ steps, kcal }) {
    const before = activities.reduce((s, a) => s + toNum(a.points), 0);
    upsertSyncedActivity('steps', steps);
    upsertSyncedActivity('calories', kcal);
    recalculateAllActivityPoints();
    const gained = activities.reduce((s, a) => s + toNum(a.points), 0) - before;
    updateDisplay();
    saveData();

    const parts = [];
    if (steps) parts.push(`${steps.toLocaleString('fr-FR')} pas`);
    if (kcal) parts.push(`${kcal} kcal`);
    const msg = `✅ ${parts.join(' + ')} importés${gained ? ` (${gained > 0 ? '+' : ''}${gained} pts)` : ''}`;
    setSyncStatus(msg, 'ok');
    showToast(msg);
}

function setSyncStatus(message, type) {
    const box = el('syncStatusMessage');
    if (!box) return;
    box.className = 'status-line ' + (type || '');
    box.textContent = message;
}

async function pasteSyncFromClipboard() {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
        setSyncStatus('Lecture du presse-papiers non supportée ici.', 'err');
        return;
    }
    try {
        const text = await navigator.clipboard.readText();
        const payload = parseSyncPayload(text);
        if (!payload) {
            setSyncStatus('Rien de valide dans le presse-papiers (attendu : steps=8000).', 'warn');
            return;
        }
        applyHealthSync(payload);
    } catch {
        setSyncStatus('Accès au presse-papiers refusé.', 'err');
    }
}

// Réception via lien ?steps=…&kcal=…
function handleUrlSync() {
    const params = new URLSearchParams(location.search);
    if (!params.has('steps') && !params.has('kcal') && !params.has('calories')) return;
    const payload = parseSyncPayload(params.toString());
    history.replaceState(null, '', location.pathname);   // nettoie l'URL pour ne pas réimporter au rechargement
    if (payload) {
        checkNewDay();
        applyHealthSync(payload);
        showTab('activity');
    } else {
        showToast('❌ Données de synchro invalides');
    }
}

function initSync() {
    const example = el('syncUrlExample');
    if (example) example.textContent = `${location.origin}${location.pathname}?steps=8000`;
    handleUrlSync();
}
